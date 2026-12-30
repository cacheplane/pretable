/* global document, requestAnimationFrame, MouseEvent, KeyboardEvent, HTMLInputElement, Event */
// Measure from Save through the first frame with both committed totals and
// the correct body. Include an async validator and a delayed rows owner.
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  createRowsHistory,
} from "../packages/core/dist/index.mjs";
import { PretableSurface } from "../packages/react/dist/index.mjs";
import "../packages/ui/themes/pretable.css";
import "../packages/ui/grid.css";
async function frame(label, condition) {
  for (let i = 0; i < 180; i++) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    if (condition()) return;
  }
  throw Error("Missing " + label);
}
globalThis.batchFrame = async (owner, samples) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const el = (selector) => container.querySelector(selector);
  const button = (text) =>
    Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent.trim() === text,
    );
  let validation,
    host,
    saving = false;
  const c = createColumnHelper();
  const columns = [
    c.accessor("amount", {
      type: "number",
      header: "Amount",
      editable: true,
      aggregate: "sum",
      validate() {
        if (!saving) return true;
        const t = performance.now();
        return new Promise((resolve) =>
          setTimeout(() => {
            validation = performance.now() - t;
            resolve(true);
          }, 20),
        );
      },
    }),
  ];
  let rows = Array.from({ length: 10002 }, (_, id) => ({ id, amount: 20 }));
  const model =
    owner === "model" ? createLocalRowModel({ rows, columns }) : undefined;
  const config = { owner: "orders", policy: "allow-all" };
  function swap(batch) {
    const next = rows.slice();
    for (const item of batch.rows) next[item.rowId] = item.row;
    if (
      !batch.rows.every((r) => r.version === rows[r.rowId]) ||
      (batch.isCurrent &&
        (!batch.isCurrent() ||
          !batch.targets.every((t) => rows[t.rowId] === t.version)))
    )
      return false;
    rows = next;
    const start = performance.now();
    setTimeout(() => {
      host = performance.now() - start;
      draw();
    }, 20);
    return true;
  }
  const history = model
    ? createModelHistory(model, config)
    : createRowsHistory({
        ...config,
        getRow: (id) => rows[id],
        getRowId: (r) => r.id,
        compareAndSwap: swap,
        compareAndSwapRange: swap,
      });
  const batchEdit = {
    owner: "orders",
    generation: 0,
    coverage: "complete",
    columnIds: ["amount"],
    rowLabel: (id) => "Order " + id,
  };
  const summaries = {
    all: { authority: "engine" },
    filtered: { authority: "engine" },
  };
  function draw() {
    root.render(
      createElement(PretableSurface, {
        ...(model ? { model } : { rows, columns }),
        history,
        batchEdit,
        summaries,
        ariaLabel: "Orders",
        toolPanel: false,
        viewportHeight: 420,
      }),
    );
  }
  const cell = () =>
    el(
      '[data-pretable-row-id="1"] [data-pretable-cell][data-pretable-column-id="amount"]',
    );
  const sum = (scope) =>
    Number(
      el(
        '[data-pretable-summary-scope="' +
          scope +
          '"] [data-pretable-summary-column="amount"]',
      )?.textContent.replaceAll(",", ""),
    );
  const totals = (total) => sum("filtered") === total && sum("all") === total;
  const observations = [];
  try {
    draw();
    for (let i = 0; i < samples; i++) {
      const value = i % 2 ? 20 : 55;
      await frame(
        "ready",
        () => button("Batch edit") && cell() && totals(i % 2 ? 200075 : 200040),
      );
      button("Batch edit").click();
      await frame("session", () => button("Done"));
      cell().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      await frame(
        "editor",
        () => document.activeElement instanceof HTMLInputElement,
      );
      const input = document.activeElement;
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      ).set.call(input, String(value));
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await frame("input", () => input.value === String(value));
      input.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
      );
      await frame(
        "draft",
        () => button("Save 1 change") && totals(i % 2 ? 200075 : 200040),
      );
      saving = true;
      host = validation = 0;
      const start = performance.now();
      button("Save 1 change").click();
      await frame(
        "published",
        () =>
          button("Batch edit") &&
          totals(200020 + value) &&
          Number(cell()?.textContent) === value,
      );
      observations.push({
        elapsed: performance.now() - start,
        validation,
        host,
      });
      saving = false;
    }
    return observations;
  } finally {
    root.unmount();
    container.remove();
    history.dispose();
    model?.dispose();
  }
};
