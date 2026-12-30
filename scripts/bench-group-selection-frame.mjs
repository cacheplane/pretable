/* global document, requestAnimationFrame -- Chromium only */
import { createElement, useState } from "react";
import { flushSync } from "react-dom";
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
async function until(predicate, stage, start) {
  for (;;) {
    await frame();
    const correct = predicate();
    const end = performance.now();
    if (end - start > 60_000)
      throw Error("Missing " + stage + " after " + (end - start) + " ms");
    if (correct) return end;
  }
}

globalThis.groupFrame = async function (count, ownership, policy = "legacy") {
  const legacy = policy === "legacy";
  const flat = policy === "allowed";
  const sparse = policy === "denied";
  let matching = sparse ? Math.floor(count / 100) : count;
  const rows = Array.from({ length: count }, (_, id) => ({
    id,
    region: "West",
    desk: policy === "scattered" ? Math.floor(id / 16) : id % 16,
    ...(!legacy && { held: sparse || (!flat && id % 7 === 1) }),
  }));
  const query = {
    filters: sparse
      ? [{ columnId: "id", operator: "lt", value: matching }]
      : [],
    sort: [],
    rowGroups: flat ? [] : [{ columnId: "region" }, { columnId: "desk" }],
  };
  const initialExpansion = { kind: sparse ? "expanded" : "collapsed" };
  const c = createColumnHelper();
  const schema = [
    c.accessor("region", { type: "text" }),
    c.accessor("desk", { type: "number" }),
    c.accessor("id", { type: "number" }),
  ];
  let source;
  function mount() {
    // Both owners construct their model inside the initial measurement.
    source =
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
    root.render(createElement(Orders));
  }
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
  let publish;
  let firstDecision;
  function Orders() {
    const [data, setData] = useState(source);
    publish = setData;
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
      ...data,
      ariaLabel: "Orders",
      toolPanel: false,
      viewportHeight: 360,
      onGridReady: (value) => {
        grid = value;
      },
      rowSelectionColumn: {
        enabled: true,
        ...(!legacy && {
          eligibility: ({ row }) => {
            firstDecision ??= performance.now();
            return row.held ? { eligible: false, reason: "On hold" } : true;
          },
        }),
        groupSelection: {
          scope: "matching",
          owner: "orders",
          generation: 0,
          coverage: "complete",
        },
      },
    });
  }
  async function cancelGroup() {
    // Cancel from the rendered control while the first large job is live.
    const start = performance.now();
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
    if (!legacy) return;
    await until(() => !grid.checkedRows.busy, "cancelled group", start);
    await frame();
    if (
      proposals ||
      grid.checkedRows.checked ||
      group().getAttribute("aria-checked") !== "false"
    )
      throw Error("Cancelled group changed checks");
  }

  async function measureEligibility() {
    const header = () =>
      container.querySelector("[data-pretable-row-select-all]");
    const allowed = new Set(
      rows.filter((row) => row.id < matching && !row.held).map((row) => row.id),
    );
    const expected = new Set();
    async function measure(action, invoke) {
      const checked = expected.size;
      let visibleMatches = 0;
      for (const id of expected) if (id < matching) visibleMatches++;

      const state = !visibleMatches
        ? "false"
        : visibleMatches === allowed.size
          ? "true"
          : "mixed";
      const correct = (box) =>
        box?.getAttribute("aria-checked") === state &&
        box.disabled === !allowed.size;
      hostWait = 0;
      const start = performance.now();
      let settleStart = start;
      if (["initial", "hold", "release", "filter"].includes(action)) {
        // The rows owner builds its local model during render and applies
        // saved records in a layout effect. Flush only source publications.
        // The first rule can run inside the commit. Start the deadline there
        // or at flush return, whichever comes first. Async work stays timed.
        firstDecision = undefined;
        flushSync(invoke);
        settleStart = firstDecision ?? performance.now();
      } else {
        // Include the complete gesture, including synchronous processing.
        await invoke();
      }
      const end = await until(
        () => {
          const checks = grid?.checkedRows;
          return (
            checks &&
            !checks.busy &&
            checks.total === matching &&
            checks.eligible === allowed.size &&
            checks.checked === checked &&
            checks.matching === visibleMatches &&
            checks.collapsed === (flat || sparse ? 0 : visibleMatches) &&
            correct(header()) &&
            (flat || correct(group()))
          );
        },
        policy + " " + action,
        settleStart,
      );
      const ms = end - start;
      const setupMs = settleStart - start;
      samples.push({
        action,
        ms,
        setupMs,
        settleMs: ms - setupMs,
        hostWait,
        frameExcludingHostMs: ms - hostWait,
      });
      // The full membership check is intentionally outside the frame timer.
      const { ids } = grid.checkedRows;
      if (ids.size !== expected.size) throw Error("Incorrect membership size");
      for (const id of ids)
        if (!expected.has(id)) throw Error("Unexpected checked order " + id);
      if (
        !flat &&
        !sparse &&
        container.querySelectorAll("[data-pretable-group-row]").length !== 1
      )
        throw Error("Selection expanded a closed group");
    }
    await measure("initial", mount);
    if (sparse) {
      await measure("blocked", () => {
        group().click();
        header().click();
        grid.toggleRowSelection(0);
      });
      if (proposals) throw Error("Proposed an unavailable check");
      return;
    }
    if (!flat) await measure("cancel", cancelGroup);
    for (const id of allowed) expected.add(id);
    if (flat) await measure("header", () => header().click());
    else await measure("group", () => group().click());
    expected.delete(0);
    await measure("leaf", () => grid.toggleRowSelection(0));
    expected.add(0);
    await measure("complete", () => header().click());
    expected.delete(0);
    await measure("replace", () =>
      grid.setRowSelection({ kind: "all", excludedRowIds: [0] }),
    );
    if (!flat) {
      // ID 2 was accepted before the hold. A release must leave it unchecked.
      async function save(held) {
        if (held) {
          expected.delete(2);
          allowed.delete(2);
        } else allowed.add(2);
        const replacement = controlled
          ? rows.with(2, { ...rows[2], held })
          : undefined;
        await measure(held ? "hold" : "release", () => {
          if (controlled) publish({ ...source, rows: replacement });
          else
            source.model.applyTransaction({
              update: [{ id: 2, changes: { held } }],
            });
        });
      }
      await save(true);
      await save(false);
      matching = Math.floor(count / 100);
      for (const id of allowed) if (id >= matching) allowed.delete(id);
      const filtered = {
        ...query,
        filters: [{ columnId: "id", operator: "lt", value: matching }],
      };
      await measure("filter", () => {
        if (controlled) publish((data) => ({ ...data, query: filtered }));
        else source.model.setQuery(filtered);
      });
    }
    expected.clear();
    await measure("clear", () => grid.clearChecks());
    if (controlled && proposals !== 5)
      throw Error("Unexpected number of proposals");
  }
  try {
    if (!legacy) {
      await measureEligibility();
      return samples;
    }
    flushSync(mount);
    await until(
      () => grid && container.querySelector("[data-pretable-group-row]"),
      "collapsed West",
      performance.now(),
    );
    if (!group()) throw Error("No group checkbox");
    await cancelGroup();
    for (const checked of [true, false, true, false]) {
      const start = performance.now();
      group().click();
      const end = await until(
        () =>
          group()?.getAttribute("aria-checked") === String(checked) &&
          grid.checkedRows?.checked === (checked ? count : 0),
        "checked count",
        start,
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
    source?.model?.dispose();
  }
};
