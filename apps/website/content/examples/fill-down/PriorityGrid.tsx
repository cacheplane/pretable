"use client";

import { useEffect, useRef, useState } from "react";
import { createLocalRowModel, createModelHistory } from "@pretable/core";
import {
  PretableSurface,
  useDisposeOnUnmount,
  type PretableSelectionFor,
  type PretableSurfaceGrid,
} from "@pretable/react";

import {
  columns,
  orders,
  scenarios,
  type Order,
  type Scenario,
} from "./orders";
import styles from "./orders.module.css";

// [!focus:start]
const rangeEdit = {
  coverage: "complete",
  columnIds: ["priority"],
  generation: 0,
  fillDown: true,
  fillHandle: true,
} as const;

function createOrders(scenario: Scenario) {
  const rows = orders(scenario);
  const locked = new Set(rows.filter((row) => row.locked).map((row) => row.id));
  const model = createLocalRowModel({ rows, columns });
  const history = createModelHistory(model, {
    owner: "order-priorities",
    policy: {
      generation: () => 0,
      authorize: ({ fields }) =>
        fields.every(({ rowId }) => !locked.has(rowId)),
    },
  });
  // [!focus:end]

  // Simulate an external update during the first check of these destinations.
  let changeSource = scenario === "Source changes";
  async function beforeRowChange(changes: readonly { rowId: string }[]) {
    if (changes.length < 2) return;
    const request = history.getSnapshot();
    await new Promise((resolve) => setTimeout(resolve, 350));
    if (
      changeSource &&
      changes[0]?.rowId === "0003" &&
      request === history.getSnapshot()
    ) {
      changeSource = false;
      model.applyTransaction({
        update: [{ id: "0002", changes: { priority: "Normal" } }],
      });
    }
  }
  return { model, history, beforeRowChange };
}

type Grid = PretableSurfaceGrid<Order, string, typeof columns>;

function Report({ scenario }: { scenario: Scenario }) {
  const [{ model, history, beforeRowChange }] = useState(() =>
    createOrders(scenario),
  );
  useDisposeOnUnmount(history);
  useDisposeOnUnmount(model);
  const [selection, setSelection] = useState<
    PretableSelectionFor<typeof columns>
  >({
    anchor: { rowId: "0002", columnId: "priority" },
    ranges: [
      {
        startRowId: "0002",
        startColumnId: "priority",
        endRowId:
          scenario === "Try dragging"
            ? "0002"
            : scenario === "16 cells"
              ? "0017"
              : "0005",
        endColumnId: "priority",
      },
    ],
  });
  const [grid, setGrid] = useState<Grid | null>(null);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (grid && scenario === "Try dragging")
      host.current
        ?.querySelector<HTMLElement>('[role="gridcell"][aria-selected="true"]')
        ?.focus();
  }, [grid, scenario]);

  useEffect(() => {
    if (!grid || typeof ResizeObserver === "undefined") return;
    const root = host.current!;
    const observer = new ResizeObserver(() => {
      grid.setColumnVisible("region", root.clientWidth >= 560);
      grid.setColumnVisible("date", root.clientWidth >= 430);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, [grid]);

  return (
    <div ref={host}>
      <PretableSurface
        ariaLabel="Order priorities"
        model={model}
        history={history}
        rangeEdit={rangeEdit}
        beforeRowChange={beforeRowChange}
        state={{ selection }}
        onSelectionChange={setSelection}
        onGridReady={setGrid}
        getBodyCellProps={({ columnId, row }) =>
          columnId === "priority" && row.locked
            ? { "aria-readonly": true }
            : undefined
        }
        messages={{
          fillDownLabel: ({ part, rowId, defaultLabel }) =>
            part === "row" ? `Order ${rowId}` : defaultLabel!,
        }}
        locale="en-US"
        toolPanel={false}
        viewportHeight={244}
      />
    </div>
  );
}

export function PriorityGrid() {
  const [scenario, setScenario] = useState<Scenario>("Four cells");
  const [run, setRun] = useState(0);
  function restart(next: Scenario) {
    setScenario(next);
    setRun((n) => n + 1);
  }

  return (
    <div className={styles.orders} data-density="compact">
      <div className={styles.toolbar}>
        <div className={styles.title}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            aria-hidden="true"
          >
            <rect x="2" y="2" width="16" height="16" rx="3" />
            <path d="M2 7h16M2 12.5h16M8 7v11" />
          </svg>
          <strong>Orders</strong>
          <span>West · Q1–Q2</span>
        </div>
        <div className={styles.actions}>
          <button type="button" onClick={() => restart("Try dragging")}>
            Try dragging
          </button>
          <button type="button" onClick={() => restart("Four cells")}>
            Reset
          </button>
        </div>
      </div>
      <Report key={run} scenario={scenario} />
      <div className={styles.scenarios}>
        <div role="group" aria-label="Try a scenario">
          {(Object.keys(scenarios) as (keyof typeof scenarios)[]).map(
            (name) => (
              <button
                key={name}
                type="button"
                aria-pressed={scenario === name}
                onClick={() => restart(name)}
              >
                {name}
              </button>
            ),
          )}
        </div>
        <div aria-live="polite">
          {scenario === "Try dragging"
            ? "Drag the corner square from 0002 to 0005, or press Shift+Down three times and choose Fill Down."
            : scenarios[scenario]}
        </div>
      </div>
    </div>
  );
}
