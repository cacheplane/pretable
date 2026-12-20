// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { PretableSurface, Pretable } from "../public_api";
import { fixture, remoteColumns } from "./remote-fixture";
afterEach(cleanup);
it("rejects mixed remote inputs and writers before any demand", () => {
  const { model, read } = fixture();
  for (const prop of [
    "model",
    "rows",
    "resultMeta",
    "processing",
    "onPaste",
    "onRowChange",
    "beforeRowChange",
    "history",
    "pivot",
    "onTelemetryChange",
    "remoteQuery",
  ]) {
    const mixed = {
      ariaLabel: "Orders",
      remoteModel: model,
      columns: remoteColumns,
      viewportHeight: 160,
      [prop]: vi.fn(),
    };
    expect(() => render(<PretableSurface {...mixed} />)).toThrow(/remote/i);
  }
  expect(read).not.toHaveBeenCalled();
  model.dispose();
});
it("reads formatted cells without calling column writers, even on edit gestures", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const fail = vi.fn(() => {
    throw new Error("editor invoked");
  });
  const columns = [
    {
      ...remoteColumns[0],
      editable: fail,
      validate: fail,
      parseEditValue: fail,
      formatEditValue: fail,
      renderEditor: fail,
      setValue: fail,
      numberFormat: { minimumFractionDigits: 2 },
    },
  ] as const;
  const { unmount } = render(
    <PretableSurface
      ariaLabel="Orders"
      remoteModel={model}
      columns={columns}
      viewportHeight={160}
      locale="en"
    />,
  );
  const cell = await screen.findByText("42.00");
  expect(screen.getByRole("treegrid")).toHaveAttribute("aria-readonly", "true");
  fireEvent.doubleClick(cell);
  fireEvent.keyDown(cell, { key: "F2" });
  fireEvent.paste(cell);
  expect(fail).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  unmount();
  expect(model.getStatus().state).toBe("ready");
  model.dispose();
});
it("uses a managed provider in the drop-in and shows only resident records", async () => {
  const { provider, query, model } = fixture(false, 1000000);
  render(
    <Pretable
      ariaLabel="Large"
      columns={remoteColumns}
      remoteProvider={provider}
      remoteQuery={query}
    />,
  );
  await screen.findByText("42");
  expect(screen.getByRole("treegrid")).toHaveAttribute(
    "aria-rowcount",
    "1000001",
  );
  expect(screen.getAllByRole("row").length).toBeLessThan(100);
  model.dispose();
});

it("keeps manual telemetry and remote provider demand independent when co-mounted", async () => {
  const { model, query, read } = fixture();
  await model.setQuery(query);
  const manual = vi.fn();
  const view = render(
    <>
      <PretableSurface
        ariaLabel="Remote"
        viewportHeight={180}
        remoteModel={model}
        columns={remoteColumns}
      />
      <PretableSurface
        ariaLabel="Manual"
        columns={[{ id: "name", widthPx: 120 }]}
        rows={[{ id: 1, name: "Ada" }]}
        viewportHeight={180}
        processing={{ sort: "external", filter: "external" }}
        resultMeta={{
          datasetKey: "local",
          window: { start: 0, hasMore: true },
          total: { kind: "exact", count: 40 },
        }}
        onTelemetryChange={manual}
      />
    </>,
  );
  await screen.findByText("42");
  expect(screen.getByText("Ada")).toBeInTheDocument();
  expect(manual).toHaveBeenCalled();
  expect(read).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(model.getDiagnostics()).toMatchObject({
    listeners: 0,
    measurements: 0,
  });
  model.dispose();
});
it("aligns group labels and server aggregates within the planned height", async () => {
  const { model, query, provider } = fixture(true, 1, 10, true);
  render(
    <PretableSurface
      ariaLabel="Groups"
      viewportHeight={150}
      remoteProvider={provider}
      remoteQuery={query}
      columns={remoteColumns}
    />,
  );
  const cell = await screen.findByText("85");
  expect(cell.closest('[role="row"]')).toHaveStyle({
    height: "36px",
    overflow: "hidden",
  });
  expect(screen.getByRole("button", { name: /Team 0/ })).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  model.dispose();
});
