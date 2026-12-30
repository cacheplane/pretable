/* global document, requestAnimationFrame */
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  createColumnHelper,
  createLocalRowModel,
} from "../../packages/core/dist/index.mjs";
import { PretableSurface } from "../../packages/react/dist/index.mjs";
import "../../packages/ui/themes/pretable.css";
import "../../packages/ui/grid.css";

globalThis.cold = async function ({ shape, owner, n, rule, builder }) {
  const flat = shape === "flat";
  const rows = Array.from({ length: n }, (_, id) => ({
    id,
    region: "West",
    desk: shape === "many" ? Math.floor(id / 16) : id % 16,
    held: id % 7 === 1,
  }));
  const expected = n - (rule ? Math.floor((n + 5) / 7) : 0);
  const query = {
    filters: [],
    sort: [],
    rowGroups: flat ? [] : [{ columnId: "region" }, { columnId: "desk" }],
  };
  const initialExpansion = { kind: "collapsed" };
  const c = createColumnHelper();
  const columns = [
    c.accessor("region", { type: "text" }),
    c.accessor("desk", { type: "number" }),
    c.accessor("id", { type: "number" }),
  ];
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  let grid,
    source,
    first,
    last,
    calls = 0;
  const reasonReads = [];
  const marks = {};
  globalThis.__draft = builder === "draft";
  globalThis.__mark = (name) => {
    if (name in marks) throw Error("repeated " + name);
    marks[name] = performance.now();
  };
  function Orders() {
    const [checkedRows, accept] = useState(null);
    return createElement(PretableSurface, {
      ...source,
      ...(owner === "rows"
        ? {
            state: { checkedRows },
            onCheckedRowsChange: (change) => accept(change.value),
          }
        : {}),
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
        ...(rule
          ? {
              eligibility: ({ row }) => {
                first ??= performance.now();
                if (calls < n) {
                  if (row.id !== calls) throw Error("Unexpected scan order");
                  if (++calls === n) last = performance.now();
                } else {
                  if (!flat || !row.held)
                    throw Error("Unexpected second evaluation");
                  reasonReads.push(row.id);
                }
                return row.held ? { eligible: false, reason: "On hold" } : true;
              },
            }
          : {}),
      },
    });
  }
  const start = performance.now();
  flushSync(() => {
    source =
      owner === "model"
        ? {
            model: createLocalRowModel({
              rows,
              columns,
              query,
              initialExpansion,
            }),
          }
        : {
            rows,
            columns: columns.map(({ id, type }) => ({
              id,
              type,
              header: id,
              widthPx: 140,
            })),
            getRowId: (row) => row.id,
            query,
            onQueryChange: () => {},
            initialExpansion,
          };
    root.render(createElement(Orders));
  });
  const flushed = performance.now();
  const valid = (box) =>
    box?.getAttribute("aria-checked") === "false" && !box.disabled;
  for (;;) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const x = grid?.checkedRows;
    const correct =
      x &&
      !x.busy &&
      x.total === n &&
      x.eligible === expected &&
      x.checked === 0 &&
      x.matching === 0 &&
      x.collapsed === 0 &&
      valid(container.querySelector("[data-pretable-row-select-all]")) &&
      (flat ||
        valid(
          container.querySelector(
            '[data-pretable-group-row] [role="checkbox"]',
          ),
        ));
    const end = performance.now();
    if (end - flushed > 60000)
      throw Error(
        JSON.stringify({
          expected,
          eligible: x?.eligible,
          busy: x?.busy,
          total: x?.total,
          calls,
          correct,
        }),
      );
    if (!correct) continue;
    if (
      !flat &&
      container.querySelectorAll("[data-pretable-group-row]").length !== 1
    )
      throw Error("Expected closed West");
    if (calls !== (rule ? n : 0)) throw Error("Wrong decision count " + calls);
    if (
      !Number.isFinite(marks.indexed) ||
      (!flat &&
        !Number.isFinite(globalThis.__draft ? marks.seal : marks.persistent))
    )
      throw Error("Missing marks " + JSON.stringify(marks));
    const ms = (x) => +x.toFixed(1);
    return {
      shape,
      owner,
      n,
      rule,
      builder,
      expected,
      calls,
      reasonReads,
      ms: ms(end - start),
      setup: ms((first ?? flushed) - start),
      store: ms(marks.stored - marks.store),
      index: ms(marks.indexed - marks.index),
      flush: ms(flushed - start),
      decisions: rule ? ms(last - first) : 0,
      settle: ms(end - (first ?? flushed)),
    };
  }
};
