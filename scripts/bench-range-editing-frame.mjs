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
import { mountedHandle } from "./bench-range-editing-handle.mjs";
import "../packages/ui/themes/pretable.css";
import "../packages/ui/grid.css";

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
async function until(predicate, stage = "Range frame", frames = 120) {
  for (let i = 0; i < frames; i++) {
    await frame();
    if (predicate()) return;
  }
  throw Error(stage + " never became current");
}

globalThis.rangeFrame = async function (operation, wait, samples) {
  const fillHandle = operation === "fillHandle";
  const fillDown = fillHandle || operation === "fillDown";
  const c = createColumnHelper();
  function amount(id) {
    if (fillHandle) return id === 0 ? 50 : id < 16 ? 10 : null;
    return id === 0 ? 100 : id === 4 ? null : 20;
  }
  const rows = Array.from({ length: fillHandle ? 10002 : 5 }, (_, id) => ({
    id,
    status: "Pending",
    amount: amount(id),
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
      ...(fillHandle && { align: "start" }),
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
    fillHandle,
  };
  const selection = {
    ranges: [
      {
        startRowId: firstId,
        endRowId: fillHandle ? 0 : 3,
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
      onFocusChange: mounted?.onFocusChange,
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
  const mounted = fillHandle
    ? mountedHandle({ el, cell, history, until })
    : undefined;
  const initial = fillHandle ? "200" : "160";
  const filled = fillHandle ? "800" : "400";
  let retained;
  try {
    root.render(createElement(Grid));
    for (let i = 0; i < samples; i++) {
      await until(
        () =>
          (fillHandle
            ? cell(0)
            : action()?.getAttribute("aria-disabled") === "false") &&
          summary("filtered") === initial &&
          summary("all") === initial,
      );
      let drag;
      if (mounted) {
        cell(0).click();
        if (i === 0) retained = await mounted.probe();
        drag = await mounted.drop();
      } else action().click();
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
          summary("filtered") === (fillDown ? filled : "100") &&
          summary("all") === (fillDown ? filled : "160") &&
          (mounted
            ? mounted.correctFrame()
            : cell(fillDown ? 0 : 4) === document.activeElement &&
              (!fillDown ||
                [0, 1, 2, 3].every(
                  (id) => cell(id)?.textContent?.trim() === "100",
                ))) &&
          model.getState().snapshot.visibleDataRowCount ===
            (fillDown ? rows.length : 2),
      );
      // elapsed spans confirmation to the correct frame, including validator delay.
      observations.push({ elapsed: performance.now() - start, delay, ...drag });
      if (mounted) await mounted.returnToSource();
      if (i + 1 < samples) el('[data-pretable-site="history-undo"]').click();
    }
    return { frames: observations, retained };
  } finally {
    root.unmount();
    container.remove();
    history.dispose();
    model.dispose();
  }
};
