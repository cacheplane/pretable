import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import { createBatcher } from "@pretable/stream-adapter";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  FIRST_STEP,
  invoicesAt,
  LAST_STEP,
  withDuplicateId,
} from "../agentRun";
import { AgentWritesDemo } from "../AgentWritesDemo";
import { CopyButton } from "../CopyButton";
import { createWorkload } from "../benchWorkload";
import { StreamingDemo } from "../StreamingDemo";
import {
  createFeed,
  FINDING_COLUMNS,
  type Finding,
  finishedRows,
  openingRows,
} from "../streamFeed";

function mockReducedMotion(matches: boolean) {
  vi.stubGlobal("matchMedia", () => ({
    matches,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

beforeEach(() => mockReducedMotion(false));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the agent run", () => {
  it("starts empty, ends finished and corrects one amount", () => {
    const start = invoicesAt(0);
    const end = invoicesAt(LAST_STEP);
    expect(
      start.every(({ status, note }) => status === "Queued" && !note),
    ).toBe(true);
    expect(
      end.every(({ status }) => status === "Matched" || status === "Needs you"),
    ).toBe(true);
    const changed = end.filter((row, i) => row.amount !== start[i]!.amount);
    expect(changed.map(({ id }) => id)).toEqual(["INV-2042"]);
    // One step earlier the last invoice is still being read.
    expect(invoicesAt(LAST_STEP - 1).at(-1)!.status).toBe("Reading");
  });

  it("opens part-filled, with work of every kind on show", () => {
    expect(invoicesAt(FIRST_STEP).map(({ status }) => status)).toEqual([
      "Matched",
      "Reading",
      "Queued",
      "Queued",
      "Queued",
    ]);
  });

  it("keeps the good rows when a batch is rejected, then recovers", async () => {
    render(<AgentWritesDemo />);
    const status = screen.getByTestId("agent-writes-status");
    expect(status.textContent).not.toContain("rejected");
    expect(withDuplicateId(invoicesAt(0))[1]!.id).toBe("INV-2041");

    fireEvent.click(screen.getByRole("button", { name: "Send a bad batch" }));
    await vi.waitFor(() =>
      expect(status.textContent).toContain("duplicate-row-id"),
    );
    expect(screen.getByRole("grid")).toBeTruthy();
    expect(screen.queryByText("Overwritten by a bad batch.")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Fix the batch" }));
    await vi.waitFor(() =>
      expect(status.textContent).not.toContain("rejected"),
    );
  });

  it("shows the finished run to people who ask for less motion", () => {
    mockReducedMotion(true);
    render(<AgentWritesDemo />);
    expect(screen.getByRole("button", { name: "Run again" })).toBeTruthy();
  });
});

/** A real row model behind a batcher, and the rows it holds. */
function batchedModel(opening: readonly Finding[]) {
  const model = createLocalRowModel({
    rows: [...opening],
    columns: FINDING_COLUMNS,
    getRowId: (row) => row.id,
  });
  const batcher = createBatcher<Finding, string>(model);
  return {
    batcher,
    rows: () => {
      const { snapshot } = model.getState();
      return snapshot
        .range(0, snapshot.visibleRowCount)
        .flatMap((entry) => (entry.kind === "data" ? [entry.row] : []));
    },
    dispose() {
      batcher.dispose();
      model.dispose();
    },
  };
}

describe("the streaming feed", () => {
  it("ends with the same rows the still state shows", () => {
    const rows = new Map(openingRows().map((row) => [row.id, row]));
    const feed = createFeed();
    const sink = {
      add: (added: readonly Finding[]) =>
        added.forEach((row) => rows.set(row.id, row)),
      update: (patches: readonly { id: string; changes: Partial<Finding> }[]) =>
        patches.forEach(({ id, changes }) =>
          rows.set(id, { ...rows.get(id)!, ...changes }),
        ),
    };
    let rounds = 0;
    while (feed.next(sink)) {
      rounds += 1;
      if (rounds > 10_000) throw new Error("The feed never ends.");
    }
    const text = (list: readonly Finding[]) =>
      list.map(({ id, finding, tokens }) => ({ id, finding, tokens }));
    expect(text([...rows.values()])).toEqual(text(finishedRows()));
  });

  it("reaches the row model whole when many rounds share one frame", () => {
    const { batcher, rows, dispose } = batchedModel(openingRows());
    const feed = createFeed();
    // No frame passes here, so an add and its row's patches share a batch.
    while (feed.next(batcher));
    batcher.flush();
    expect(rows().map(({ finding }) => finding)).toEqual(
      finishedRows().map(({ finding }) => finding),
    );
    dispose();
  });

  it("ends with the patched row when it is added and patched in one frame", () => {
    const { rows, batcher, dispose } = batchedModel([]);
    const row = finishedRows()[0]!;
    batcher.add([{ ...row, finding: "", tokens: 0 }]);
    batcher.update([{ id: row.id, changes: { finding: "Release" } }]);
    batcher.update([{ id: row.id, changes: { tokens: 2 } }]);
    batcher.flush();
    expect(rows()).toEqual([{ ...row, finding: "Release", tokens: 2 }]);

    // The batcher is still alive.
    batcher.update([{ id: row.id, changes: { tokens: 3 } }]);
    batcher.flush();
    expect(rows()[0]!.tokens).toBe(3);
    dispose();
  });

  it("ends where one call at a time would, for every order", () => {
    const [first, other] = finishedRows() as [Finding, Finding];
    const orders = (length: number): string[] =>
      length === 0
        ? [""]
        : orders(length - 1).flatMap((order) =>
            ["a", "u", "r"].map((step) => order + step),
          );
    let failures = 0;
    // The row is absent at first, and then already in the model.
    for (const opening of [[other], [first, other]])
      for (const order of [1, 2, 3, 4, 5].flatMap(orders)) {
        const send = (
          { batcher }: ReturnType<typeof batchedModel>,
          index: number,
        ) => {
          const step = order[index];
          if (step === "a") batcher.add([{ ...first, seconds: index }]);
          else if (step === "r") batcher.remove([first.id]);
          else
            batcher.update([
              { id: first.id, changes: { tokens: index, finding: order } },
            ]);
        };
        /** Runs the order, and says where it ended and what was reported. */
        const run = (flushEach: boolean) => {
          const target = batchedModel(opening);
          let error: unknown = null;
          try {
            for (let index = 0; index < order.length; index += 1) {
              send(target, index);
              if (flushEach) target.batcher.flush();
            }
            target.batcher.flush();
          } catch (reported) {
            error = reported;
          }
          const result = { rows: target.rows(), failed: error !== null };
          target.dispose();
          return result;
        };
        const single = run(true);
        if (single.failed) failures += 1;
        expect(run(false), `${order} on ${opening.length}`).toEqual(single);
      }
    expect(failures).toBeGreaterThan(100);
  });

  it("finds rows by the model's own key, not a field called id", () => {
    type Part = { sku: number; id: number; stock: number };
    const column = createColumnHelper<Part>();
    const model = createLocalRowModel({
      rows: [{ sku: 5, id: 900, stock: 1 }],
      columns: [column.accessor("stock", { header: "Stock", type: "number" })],
      getRowId: (row) => row.sku,
    });
    const batcher = createBatcher<Part, number>(model);
    batcher.add([{ sku: 7, id: 5, stock: 1 }]);
    batcher.remove([5]);
    batcher.update([{ id: 7, changes: { stock: 2 } }]);
    batcher.flush();
    const { snapshot } = model.getState();
    expect(
      snapshot
        .range(0, snapshot.visibleRowCount)
        .map((entry) => (entry.kind === "data" ? entry.row : null)),
    ).toEqual([{ sku: 7, id: 5, stock: 2 }]);
    batcher.dispose();
    model.dispose();
  });

  it("offers to play from the finished state under reduced motion", () => {
    mockReducedMotion(true);
    render(<StreamingDemo />);
    const button = screen.getByRole("button", { name: "Stream again" });
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Pause" })).toBeTruthy();
  });
});

describe("the workload on /compare", () => {
  it("has the benchmark's shape and none of its filler", () => {
    const { columns, rows } = createWorkload();
    expect(rows).toHaveLength(3000);
    expect(columns).toHaveLength(40);
    expect(columns.filter(({ wrap }) => wrap)).toHaveLength(3);
    expect(columns.filter(({ pinned }) => pinned)).toHaveLength(1);
    expect(new Set(columns.map(({ header }) => header)).size).toBe(40);
    expect(JSON.stringify(rows)).not.toMatch(/token-|text-core|baseline row/);
  });
});

describe("CopyButton", () => {
  it.each([
    ["Copied", () => Promise.resolve()],
    ["Copy failed", () => Promise.reject(new Error("denied"))],
  ])("announces %s", async (message, writeText) => {
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<CopyButton label="Copy prompt" text="hello" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy prompt" }));
    });
    expect(screen.getByRole("status").textContent).toBe(message);
  });
});
