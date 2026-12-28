// A separate, mounted measurement. Include browser scheduling, validation wait,
// focus restoration and the first animation frame with the correct summaries.
import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
} from "../packages/core/dist/index.mjs";
import { PretableSurface } from "../packages/react/dist/index.mjs";
import "../packages/ui/themes/pretable.css";
import "../packages/ui/grid.css";

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
async function until(predicate) {
  for (let i = 0; i < 120; i++) {
    await frame();
    if (predicate()) return;
  }
  throw Error("Range frame never became current");
}

globalThis.rangeFrame = async function (wait, samples) {
  const c = createColumnHelper();
  const rows = Array.from({ length: 5 }, (_, id) => ({
    id,
    status: "Pending",
    amount: id === 0 ? 100 : id === 4 ? null : 20,
  }));
  let delay = 0;
  const columns = [
    c.accessor("id", { type: "number" }),
    {
      ...c.accessor("status", { type: "enum", header: "Status" }),
      editable: true,
      options: [{ value: "Pending" }, { value: "Ready" }],
      validate(_, { row }) {
        if (!wait || row.id !== 1) return true;
        const start = performance.now();
        return new Promise((resolve) =>
          setTimeout(() => {
            delay += performance.now() - start;
            resolve(true);
          }, wait),
        );
      },
    },
    c.accessor("amount", { type: "number", aggregate: "sum" }),
  ];
  const model = createLocalRowModel({
    rows,
    columns,
    query: {
      sort: [],
      rowGroups: [],
      filters: [
        { columnId: "status", operator: "isAnyOf", value: ["Pending"] },
      ],
    },
  });
  const history = createModelHistory(model, {
    owner: "orders",
    policy: "allow-all",
  });
  const rangeEdit = {
    generation: 0,
    coverage: "complete",
    columnIds: ["status"],
  };
  const selection = {
    ranges: [
      {
        startRowId: 1,
        endRowId: 3,
        startColumnId: "status",
        endColumnId: "status",
      },
    ],
    anchor: { rowId: 1, columnId: "status" },
  };
  const summaries = {
    filtered: { authority: "engine" },
    all: { authority: "engine" },
  };
  function Grid() {
    const [value, change] = useState(selection);
    return createElement(PretableSurface, {
      model,
      history,
      rangeEdit,
      summaries,
      toolPanel: false,
      viewportHeight: 460,
      ariaLabel: "Orders",
      state: { selection: value },
      onSelectionChange: change,
    });
  }
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const el = (selector) => container.querySelector(selector);
  const summary = (scope) =>
    el(
      `[data-pretable-summary-scope="${scope}"] [data-pretable-summary-column="amount"]`,
    )?.textContent?.trim();
  const action = () => el("[data-pretable-range-action]");
  const observations = [];
  try {
    root.render(createElement(Grid));
    for (let i = 0; i < samples; i++) {
      await until(
        () =>
          action()?.getAttribute("aria-disabled") === "false" &&
          summary("filtered") === "160" &&
          summary("all") === "160",
      );
      action().click();
      await until(() => el("dialog select") === document.activeElement);
      const select = el("dialog select");
      select.value = "Ready";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      const apply = () => el('[data-pretable-site="range-apply"]');
      await until(() => apply()?.disabled === false);
      delay = 0;
      const start = performance.now();
      apply().click();
      await until(
        () =>
          !el("dialog") &&
          summary("filtered") === "100" &&
          summary("all") === "160" &&
          document.activeElement?.closest("[data-pretable-row-id]")?.dataset
            .pretableRowId === "4" &&
          model.getState().snapshot.visibleDataRowCount === 2,
      );
      observations.push({ elapsed: performance.now() - start, delay });
      if (i + 1 < samples) el('[data-pretable-site="history-undo"]').click();
    }
    return observations;
  } finally {
    root.unmount();
    container.remove();
    history.dispose();
    model.dispose();
  }
};
