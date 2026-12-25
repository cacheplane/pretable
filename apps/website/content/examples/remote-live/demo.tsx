"use client";

import { PretableSurface } from "@pretable/react";
import { blockSize, columns, query, type Station } from "./contract";
import { provider } from "./provider";
import shared from "../remote-grouped/grid.module.css";
import styles from "./grid.module.css";

export default function Demo() {
  return (
    <div className={shared.demo + " " + styles.live}>
      <PretableSurface<Station, typeof columns>
        ariaLabel="Live parcel rates by region"
        columns={columns}
        locale="en-US"
        viewportHeight={180}
        remoteProvider={provider}
        remoteQuery={query}
        remoteOptions={{ notifications: true, liveValues: true, blockSize }}
        remoteAggregateIds={{ rate: "sum" }}
        remoteSummaries={["all"]}
      />
    </div>
  );
}
