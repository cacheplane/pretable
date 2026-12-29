/* global document, requestAnimationFrame -- mounted Chromium fixture */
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

globalThis.rangeFrame = async function (operation, wait, samples) {
  const fillDown = operation === "fillDown";
  const c = createColumnHelper();
  const rows = Array.from({ length: 5 }, (_, id) => ({
    id,
    status: "Pending",
    amount: id === 0 ? 100 : id === 4 ? null : 20,
  }));
  let delay = 0;
  function validateDestination(_, { row }) {
    if (!wait || row.id !== 1) return true;
    const start = performance.now();
    return new Promise((resolve) =>
      setTimeout(() => {
        delay += performance.now() - start;
        resolve(true);
      }, wait),
    );
  }
  const columns = [
    c.accessor("id", { type: "number" }),
    {
      ...c.accessor("status", { type: "enum", header: "Status" }),
      editable: true,
      options: [{ value: "Pending" }, { value: "Ready" }],
      validate: validateDestination,
    },
    {
      ...c.accessor("amount", { type: "number", aggregate: "sum" }),
      editable: true,
      validate: validateDestination,
    },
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
  const columnId = fillDown ? "amount" : "status";
  const firstId = fillDown ? 0 : 1;
  const rangeEdit = {
    generation: 0,
    coverage: "complete",
    columnIds: [columnId],
    fillDown,
  };
  const selection = {
    ranges: [
      {
        startRowId: firstId,
        endRowId: 3,
        startColumnId: columnId,
        endColumnId: columnId,
      },
    ],
    anchor: { rowId: firstId, columnId },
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
  const cell = (id) =>
    el(
      `[data-pretable-row-id="${id}"] [data-pretable-cell][data-pretable-column-id="${columnId}"]`,
    );
  const action = () =>
    el(fillDown ? "[data-pretable-fill-down]" : "[data-pretable-range-action]");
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
      if (fillDown) {
        await until(
          () => el("[data-pretable-fill-heading]") === document.activeElement,
        );
      } else {
        await until(() => el("dialog select") === document.activeElement);
        const select = el("dialog select");
        select.value = "Ready";
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const apply = () => el('[data-pretable-site="range-apply"]');
      await until(() => apply()?.disabled === false);
      delay = 0;
      const start = performance.now();
      apply().click();
      await until(
        () =>
          !el("dialog") &&
          summary("filtered") === (fillDown ? "400" : "100") &&
          summary("all") === (fillDown ? "400" : "160") &&
          cell(fillDown ? 0 : 4) === document.activeElement &&
          (!fillDown ||
            [0, 1, 2, 3].every(
              (id) => cell(id)?.textContent?.trim() === "100",
            )) &&
          model.getState().snapshot.visibleDataRowCount === (fillDown ? 5 : 2),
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
