/* global document, requestAnimationFrame -- Chromium only */
import { createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  createColumnHelper,
  createLocalRowModel,
} from "../packages/core/dist/index.mjs";
import { PretableSurface } from "../packages/react/dist/index.mjs";
import "../packages/ui/themes/pretable.css";
import "../packages/ui/grid.css";

// Time to the first frame with the right checkbox and count. This includes
// scheduler waits, unlike the engine's per-turn CPU measurements.
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
async function until(predicate, stage) {
  const start = performance.now();
  do {
    await frame();
    if (predicate()) return performance.now();
  } while (performance.now() - start < 60_000);
  throw Error("Missing " + stage);
}

globalThis.groupFrame = async function (count, ownership) {
  const rows = Array.from({ length: count }, (_, id) => ({
    id,
    region: "West",
    desk: id % 16,
  }));
  const query = {
    filters: [],
    sort: [],
    rowGroups: [{ columnId: "region" }, { columnId: "desk" }],
  };
  const initialExpansion = { kind: "collapsed" };
  const c = createColumnHelper();
  const schema = [
    c.accessor("region", { type: "text" }),
    c.accessor("desk", { type: "number" }),
    c.accessor("id", { type: "number" }),
  ];
  const source =
    ownership === "model"
      ? {
          model: createLocalRowModel({
            rows,
            columns: schema,
            query,
            initialExpansion,
          }),
        }
      : {
          rows,
          columns: schema.map(({ id, type }) => ({
            id,
            header: id,
            type,
            widthPx: 140,
          })),
          getRowId: (row) => row.id,
          query,
          onQueryChange: () => {},
          initialExpansion,
        };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let grid;
  const samples = [];
  const group = () =>
    container.querySelector('[data-pretable-group-row] [role="checkbox"]');
  let hostWait = 0;
  let proposals = 0;
  const controlled = ownership === "rows";
  function Orders() {
    const [checkedRows, accept] = useState(null);
    return createElement(PretableSurface, {
      ...(controlled
        ? {
            state: { checkedRows },
            onCheckedRowsChange(change) {
              proposals++;
              const start = performance.now();
              const before = grid.checkedRows.checked;
              setTimeout(() => {
                if (grid.checkedRows.checked !== before)
                  throw Error("Published without host acceptance");
                hostWait = performance.now() - start;
                accept(change.value);
              }, 20);
            },
          }
        : {}),
      ...source,
      ariaLabel: "Orders",
      toolPanel: false,
      viewportHeight: 360,
      onGridReady: (value) => {
        grid = value;
      },
      rowSelectionColumn: {
        enabled: true,
        groupSelection: {
          scope: "matching",
          owner: "orders",
          generation: 0,
          coverage: "complete",
        },
      },
    });
  }
  try {
    root.render(createElement(Orders));
    await until(
      () => grid && container.querySelector("[data-pretable-group-row]"),
      "collapsed West",
    );
    if (!group()) throw Error("No group checkbox");
    {
      // Cancel from the rendered control while the first large job is live.
      group().click();
      await Promise.resolve();
      const cancel = Array.from(
        container.querySelectorAll("[data-pretable-checks-actions] button"),
      ).find((button) => button.textContent === "Cancel");
      if (
        !cancel ||
        !grid.checkedRows.busy ||
        !container
          .querySelector("[data-pretable-checks-status]")
          ?.textContent.includes("West")
      )
        throw Error("No cancellable group progress");
      cancel.click();
      await until(() => !grid.checkedRows.busy, "cancelled group");
      await frame();
      if (
        proposals ||
        grid.checkedRows.checked ||
        group().getAttribute("aria-checked") !== "false"
      )
        throw Error("Cancelled group changed checks");
    }
    for (const checked of [true, false, true, false]) {
      const start = performance.now();
      group().click();
      const end = await until(
        () =>
          group()?.getAttribute("aria-checked") === String(checked) &&
          grid.checkedRows?.checked === (checked ? count : 0),
        "checked count",
      );
      if (container.querySelectorAll("[data-pretable-group-row]").length !== 1)
        throw Error("Selection expanded a closed group");
      samples.push({ ms: end - start, hostWait });
    }
    if (controlled && proposals !== samples.length)
      throw Error("Unexpected number of proposals");
    return samples;
  } finally {
    root.unmount();
    container.remove();
    source.model?.dispose();
  }
};
