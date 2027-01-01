/* global document, requestAnimationFrame, cancelAnimationFrame */
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import * as core from "/packages/core/dist/index.mjs";
import { PretableSurface } from "/packages/react/dist/index.mjs";
import "/packages/ui/themes/pretable.css";
import "/packages/ui/grid.css";

globalThis.cold = async function ({
  shape,
  owner,
  n,
  rule,
  builder,
  cooperative,
}) {
  const flat = shape === "flat";
  const rows = Array.from({ length: n }, (_, id) => ({
    id: shape === "strings" ? String(id) : id,
    region: "West",
    desk: shape === "mixed" ? Math.floor(((id*65537)%n)/16) : shape !== "few" && !flat ? Math.floor(id / 16) : id % 16,
    held: id % 7 === 1,
  }));
  const expected = n - (rule ? Math.floor((n + 5) / 7) : 0);
  const query = {
    filters: [],
    sort: [],
    rowGroups: flat ? [] : [{ columnId: "region" }, { columnId: "desk" }],
  };
  const initialExpansion = { kind: "collapsed" };
  const c = core.createColumnHelper();
  const columns = [
    c.accessor("region", { type: "text" }),
    c.accessor("desk", { type: "number" }),
    c.accessor("id", { type: shape==="strings"?"text":"number", ...(shape==="sum"? {aggregate:"sum"}:{}) }),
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
                  if (row.id !== (shape==="strings"?String(calls):calls)) throw Error("Unexpected scan order");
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
  const options = { rows, columns, query, initialExpansion };
  const ms = (x) => +x.toFixed(1);
  const phases = []; const moments={};
  performance.mark("profile-start");const start = performance.now();const gaps=[];
  let prepared, preparation;
  if (cooperative) {
    const prepare = core.prepareLocalRowModel;
    let over50=0,over100=0,over33=0; let previous = start,
      frames = 0,
      maxGap = 0;
    function sample() {
      const now = performance.now(); if(now-previous>50)over50++;if(now-previous>100)over100++;if(now-previous>33.34)over33++;
      if(now-previous>30)gaps.push({phase:phases.at(-1),from:ms(previous-start),to:ms(now-start),gap:ms(now-previous)});maxGap = Math.max(maxGap, now - previous);
      previous = now;
    }
    function tick() {
      sample();
      frames++;
      handle = requestAnimationFrame(tick);
    }
    let handle = requestAnimationFrame(tick);
    const pending = prepare(options, {
      onPhaseChange: (phase) => { moments[phase] = performance.now(); phases.push(phase); },
    });
    const setupMs = ms(performance.now() - start);
    try {
      prepared = await pending;
    } finally {
      cancelAnimationFrame(handle);
    }
    sample(); // Include both the first and last partial frame intervals.
    preparation = {
      phases, indexingMs:ms(moments.finalizing-moments.indexing),
      frames,
      over50,over100,over33,maxGapMs: ms(maxGap),gaps:gaps.sort((a,b)=>b.gap-a.gap).slice(0,5),
      setupMs,
      prepareMs: ms(previous - start),
    };
  }
  const mount = performance.now();
  flushSync(() => {
    source =
      owner === "model"
        ? {
            model: cooperative ? prepared : core.createLocalRowModel(options),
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
  const header = () =>
    container.querySelector("[data-pretable-row-select-all]");
  const group = () =>
    container.querySelector('[data-pretable-group-row] [role="checkbox"]');
  async function untilChecked(count, since) {
    const valid = (box) =>
      box?.getAttribute("aria-checked") === String(count > 0) && !box.disabled;
    for (;;) {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const x = grid?.checkedRows;
      const correct =
        x &&
        !x.busy &&
        x.total === n &&
        x.eligible === expected &&
        x.checked === count &&
        x.matching === count &&
        x.collapsed === (flat ? 0 : count) &&
        valid(header()) &&
        (flat || valid(group()));
      const end = performance.now();
      if (end - (since ?? first ?? flushed) > 60000)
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
      if (calls !== (rule ? n : 0))
        throw Error("Wrong decision count " + calls);
      return end;
    }
  }
  const end = await untilChecked(0);
  if (cooperative) {
    const gesture = performance.now();
    (flat ? header() : group()).click();
    const selected = await untilChecked(expected, gesture);
    const { ids } = grid.checkedRows;
    if (ids.size !== expected) throw Error("Wrong selection size");
    for (const id of ids)
      if (!rows[id] || (rule && rows[id].held))
        throw Error("Wrong checked ID " + id);
    Object.assign(preparation, {
      mountMs: ms(end - mount),
      checked: ids.size,
      selectMs: ms(selected - gesture),
    });
  }
  return {
    ...preparation,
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
    flush: ms(flushed - start),
    decisions: rule ? ms(last - first) : 0,
    settle: ms(end - (first ?? flushed)),
  };
};
