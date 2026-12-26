import { createRef } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createColumnHelper } from "@pretable/core";
import { PretableSurface, type ExcelCommand } from "../../public_api";
import {
  createExcelExport,
  ExcelExportButton,
  type ExcelOptions,
  type ExcelScopeSnapshot,
} from "../index";
import { workerSession } from "../writer";
import type { Request, Response } from "../transport";

afterEach(cleanup);

const rows = Array.from({ length: 6 }, (_, index) => ({
  id: index + 1,
  region: "West",
  quarter: index === 0 ? "Q1" : "Q2",
  amount: index === 5 ? 1234567890123456 : index === 0 ? 100 : 20,
}));
const c = createColumnHelper<(typeof rows)[number]>();
const columns = [
  c.accessor("region", { header: "Region", type: "text" }),
  c.accessor("quarter", { header: "Quarter", type: "text" }),
  c.accessor("amount", { header: "Amount", type: "number" }),
] as const;

function setup(
  overrides: Partial<ExcelOptions> = {},
  pivot = false,
  data = rows,
) {
  const measures = [
    { kind: "count" },
    { kind: "avg", field: "amount" },
  ] as const;
  const snapshot = {
    sourceId: "orders",
    generation: 1,
    views: ["table", "pivot"],
    fields: ["region", "quarter", "amount"],
    coverage: "complete",
    measures,
  } as const satisfies ExcelScopeSnapshot;
  const listeners = new Set<() => void>();
  let grant: ExcelScopeSnapshot = snapshot;
  const deliver = vi.fn();
  const terminate = vi.fn();
  function createWorker() {
    const worker = {
      terminate,
      onmessage: null as null | ((event: { data: Response }) => void),
      postMessage: (message: Request) => queueMicrotask(() => receive(message)),
    };
    const receive = workerSession((data) => worker.onmessage?.({ data }));
    return worker as unknown as Worker;
  }
  const excelExport = createExcelExport({
    scope: {
      getSnapshot: () => grant,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    sourceId: "orders",
    reportName: "orders",
    createWorker,
    deliver,
    ...overrides,
  });
  const gridRef = createRef<ExcelCommand | null>();
  const authority = {
    ...snapshot,
    canInspect: true,
    pivotFields: snapshot.fields,
    detailFields: snapshot.fields,
  };
  const toolbar = render(<ExcelExportButton gridRef={gridRef} />);
  render(
    <>
      <PretableSurface
        rows={pivot ? data.slice(0, 4) : data}
        columns={columns}
        ariaLabel="Orders"
        viewportHeight={150}
        excelExport={excelExport}
        onGridReady={(grid) => {
          gridRef.current = grid;
        }}
        pivot={
          pivot
            ? {
                scope: {
                  getSnapshot: () => authority,
                  subscribe: () => () => {},
                },
                config: { rows: "region", columns: "quarter", measures },
              }
            : undefined
        }
      />
      <button>Other surface</button>
    </>,
  );
  const trigger = screen.getByRole("button", { name: "Export Excel" });
  return {
    trigger,
    deliver,
    removeTrigger: toolbar.unmount,
    open: async () => {
      trigger.focus();
      fireEvent.click(trigger);
      const dialog = within(
        screen.getByRole("dialog", { name: "Export to Excel" }),
      );
      const input = await dialog.findByRole("textbox", { name: "File name" });
      expect(document.activeElement).toBe(input);
      return {
        dialog,
        input,
        prepare: dialog.getByRole("button", { name: "Prepare workbook" }),
      };
    },
    revoke() {
      act(() => {
        grant = { ...snapshot, generation: 2, fields: [] };
        for (const fn of listeners) fn();
      });
    },
  };
}

test("an export command or pointer press cannot blur a focused draft into a commit", () => {
  const gridRef = createRef<ExcelCommand | null>();
  const save = vi.fn();
  const read = vi.fn();
  const excelExport = createExcelExport({
    sourceId: "orders",
    createWorker: vi.fn(),
    scope: { getSnapshot: read, subscribe: () => () => {} },
  });
  render(
    <>
      <ExcelExportButton gridRef={gridRef} />
      <PretableSurface
        ariaLabel="Orders"
        rows={rows}
        columns={[c.accessor("region", { type: "text", editable: true })]}
        excelExport={excelExport}
        viewportHeight={160}
        onGridReady={(grid) => {
          gridRef.current = grid;
        }}
        onRowChange={save}
      />
    </>,
  );
  fireEvent.doubleClick(screen.getAllByRole("gridcell")[0]!);
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "draft" } });
  const button = screen.getByRole("button", { name: "Export Excel" });
  expect(fireEvent.pointerDown(button)).toBe(false);
  expect(fireEvent.mouseDown(button)).toBe(false);
  fireEvent.click(button);
  expect(gridRef.current?.openExcelExport()).toBe("unavailable");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(input);
  expect((input as HTMLInputElement).value).toBe("draft");
  expect(save).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

test("reviews a bounded sample, validates a filename, announces later conversions and rejects synthetic delivery", async () => {
  const h = setup();
  const { dialog, input, prepare } = await h.open();
  expect(dialog.getByText(".xlsx").getAttribute("dir")).toBe("ltr");
  expect(dialog.getByText(/All matching rows/)).toBeTruthy();
  expect(dialog.getByText(/1 row omitted/)).toBeTruthy();
  expect(dialog.queryByText(/1234567890123456/)).toBeNull();
  expect((input as HTMLInputElement).value).toBe("orders");
  fireEvent.change(input, { target: { value: "con" } });
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect((prepare as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(input, { target: { value: "West.xlsx" } });
  fireEvent.click(prepare);
  const download = await dialog.findByRole("button", { name: "Download" });
  expect(dialog.getByText(/1 .*text.*integer/)).toBeTruthy();
  expect(document.activeElement).toBe(download);
  expect(h.deliver).not.toHaveBeenCalled();
  fireEvent.click(download);
  fireEvent.click(download);
  expect(h.deliver).not.toHaveBeenCalled();
  expect(dialog.getByText("West.xlsx")).toBeTruthy();
  expect(screen.queryByText("Download requested")).toBeNull();
  for (const key of ["Enter", " "])
    expect(fireEvent.keyDown(download, { key, repeat: true })).toBe(false);
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  expect(document.activeElement).toBe(h.trigger);
});

test("keeps a long, multiline preview value intact inside the clipped cell", async () => {
  const text = ("North ".repeat(10) + "\n").repeat(200);
  const h = setup({}, false, [{ ...rows[0]!, region: text }]);
  const { dialog } = await h.open();
  const table = within(dialog.getByRole("table"));
  const cell = table.getByRole("cell", {
    name: text.trim().replace(/\s+/g, " "),
  });
  expect(cell.querySelector("span")?.textContent).toBe(text);
});

test("shows determinate progress, cancels on Escape and restores grid focus without a trigger", async () => {
  const terminate = vi.fn();
  const h = setup({
    createWorker: () =>
      ({ postMessage: vi.fn(), terminate }) as unknown as Worker,
  });
  const { dialog, prepare } = await h.open();
  h.removeTrigger();
  fireEvent.click(prepare);
  const progress = await dialog.findByRole("progressbar", {
    name: "Writing rows",
  });
  expect(progress.getAttribute("max")).toBe("7");
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  expect(document.activeElement).toBe(cancel);
  for (const key of ["Enter", " "])
    expect(fireEvent.keyDown(cancel, { key, repeat: true })).toBe(false);
  fireEvent.keyDown(cancel, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(terminate).toHaveBeenCalledOnce();
  expect(
    document.activeElement?.closest("[data-pretable-scroll-viewport]"),
  ).toBeTruthy();
});

test("retries under a new review and clears content without stealing focus on revocation", async () => {
  const h = setup({
    createWorker() {
      throw new Error("private");
    },
  });
  const { dialog, prepare } = await h.open();
  fireEvent.click(prepare);
  fireEvent.click(await dialog.findByRole("button", { name: "Review again" }));
  await dialog.findByRole("textbox");
  const other = screen.getByText("Other surface");
  other.focus();
  h.revoke();
  expect(dialog.getByText("Export is no longer available.")).toBeTruthy();
  expect(dialog.queryByRole("table")).toBeNull();
  expect(dialog.queryByRole("textbox")).toBeNull();
  expect(document.activeElement).toBe(other);
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  expect(document.activeElement).toBe(other);
});

test("associates both applied pivot header tiers and row headings, and shows excluded drafts", async () => {
  const h = setup({ messages: { preview: "Vista previa" } }, true);
  fireEvent.click(screen.getByRole("button", { name: "Pivot" }));
  await screen.findByRole("gridcell", { name: /West, Q1, Count/ });
  fireEvent.click(screen.getByRole("button", { name: "Swap" }));
  const { dialog, input } = await h.open();
  expect((input as HTMLInputElement).value).toBe("orders-pivot");
  expect(dialog.getByText("Unapplied settings excluded")).toBeTruthy();
  const table = within(dialog.getByRole("table", { name: "Vista previa" }));
  const cell = table.getAllByRole("cell", { name: "40" })[0]!;
  expect(
    cell
      .getAttribute("headers")!
      .split(" ")
      .map((id) => document.getElementById(id)?.textContent),
  ).toEqual(["Total", expect.stringMatching(/Average/), "West"]);
  h.removeTrigger();
  fireEvent.keyDown(input, { key: "Escape" });
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Pivot" }),
  );
});

test("focuses the explanation when export is denied before review", async () => {
  const h = setup({ sourceId: "other" });
  fireEvent.click(h.trigger);
  expect(document.activeElement).toBe(
    await screen.findByText("Export is no longer available."),
  );
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(document.activeElement).toBe(h.trigger);
});

test("removes ready metadata and all notices when permission expires", async () => {
  const h = setup();
  const { dialog, prepare } = await h.open();
  fireEvent.click(prepare);
  await dialog.findByRole("button", { name: "Download" });
  h.revoke();
  expect(dialog.queryByText(/orders\.xlsx|integer|Ready/)).toBeNull();
  expect(document.activeElement).toBe(
    dialog.getByText("Export is no longer available."),
  );
  expect(dialog.queryByRole("button", { name: "Download" })).toBeNull();
  expect(h.deliver).not.toHaveBeenCalled();
});
