"use client";

import { createRemoteModel } from "@pretable/core";
import { PretableSurface, useDisposeOnUnmount } from "@pretable/react";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { hostedExport, hostedQuery, regions, type OrderRow } from "./contract";
import { columns } from "./columns";
import {
  createProvider,
  createExportAdapter,
  type Simulation,
} from "./provider";
import styles from "./grid.module.css";

export function RemoteGroupedGrid() {
  const downloadTarget = "orders-" + useId();
  const [region, setRegion] = useState("");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [requests, setRequests] = useState(0);
  const [armed, setArmed] = useState<Simulation>();
  const [{ model, arm }] = useState(() => {
    let next: Simulation | undefined;
    const provider = createProvider((child) => {
      setRequests((count) => count + 1);
      // Consume synchronously so two concurrent reads cannot both fail.
      if (!child || !next) return;
      const simulate = next;
      next = undefined;
      setArmed(undefined);
      return simulate;
    });
    const model = createRemoteModel(provider, {
      exportAdapter: createExportAdapter(downloadTarget),
      limits: { payloadEntries: 80 },
    });
    function arm(simulation: Simulation) {
      next = next === simulation ? undefined : simulation;
      setArmed(next);
    }
    return { model, arm };
  });
  useDisposeOnUnmount(model);
  const snapshot = useSyncExternalStore(
    model.subscribe,
    model.getSnapshot,
    model.getSnapshot,
  );
  useEffect(() => {
    void model.setQuery(hostedQuery(region, direction));
  }, [model, region, direction]);

  // The model has an explicit clock. Wake it even when the grid stays idle.
  const { status } = snapshot;
  const expiresAt =
    status.state === "ready" ? status.session.expiresAt : undefined;
  useEffect(() => {
    if (expiresAt === undefined) return;
    let timer: ReturnType<typeof setTimeout>;
    const check = () => {
      // A clock correction can leave time on the session when the timer fires.
      const remaining = expiresAt - Date.now();
      if (remaining > 0)
        timer = setTimeout(check, Math.min(remaining, 2_147_483_647));
      else model.checkExpiry();
    };
    check();
    return () => clearTimeout(timer);
  }, [model, expiresAt]);

  return (
    <div className={styles.demo}>
      {/* A late denial (e.g. another tab replaced the job) stays off this page. */}
      <iframe hidden title="Order CSV download" name={downloadTarget} />
      <div className={styles.filters}>
        <label>
          Region
          <select
            value={region}
            onChange={(event) => setRegion(event.target.value)}
          >
            <option value="">All regions</option>
            {regions.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Order amount
          <select
            value={direction}
            onChange={(event) =>
              setDirection(event.target.value === "asc" ? "asc" : "desc")
            }
          >
            <option value="desc">Highest first</option>
            <option value="asc">Lowest first</option>
          </select>
        </label>
      </div>
      <div className={styles.counters}>
        <span>
          Range requests <strong>{requests}</strong>
        </span>
        <span>
          Cached groups <strong>{snapshot.residentGroupCount}</strong>
        </span>
        <span>
          Cached orders <strong>{snapshot.residentLeafCount}</strong>
        </span>
      </div>
      <PretableSurface<OrderRow, typeof columns>
        ariaLabel="Orders by region and customer"
        columns={columns}
        locale="en-US"
        viewportHeight={216}
        remoteModel={model}
        remoteAggregateIds={{ amount: "amount.sum@1" }}
        remoteSummaries={["filtered", "all"]}
        remoteExport={hostedExport}
      />
      <div className={styles.simulation}>
        <button
          type="button"
          aria-pressed={armed === "timeout"}
          onClick={() => arm("timeout")}
        >
          Fail next load
        </button>
        <button
          type="button"
          aria-pressed={armed === "expired"}
          onClick={() => arm("expired")}
        >
          Expire next load
        </button>
        <span role="status">
          {armed
            ? "Expand an uncached group, then choose " +
              (armed === "timeout" ? "Retry." : "Refresh.")
            : "Test recovery on the next uncached group."}
        </span>
      </div>
    </div>
  );
}
