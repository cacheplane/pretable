import {
  createColumnHelper,
  prepareRemoteQuery,
  type PretableRemoteQuery,
  type PretableRemoteProvider,
  type PretableRemoteReadHandle,
  type PretableRemoteSignal,
} from "@pretable/core";
const helper = createColumnHelper<{
  id: number;
  name: string;
  amount: number;
}>();
const columns = [
  helper.accessor("name", { type: "text" }),
  helper.accessor("amount", { type: "number" }),
] as const;
declare const query: PretableRemoteQuery<typeof columns>;
declare const provider: PretableRemoteProvider<
  { id: number; name: string; amount: number },
  typeof columns
>;
prepareRemoteQuery(query, provider.capabilities);
const goodFilter: PretableRemoteQuery<typeof columns>["filters"] = [
  { columnId: "amount", operator: "gt", value: 1 },
];
const badFilter: PretableRemoteQuery<typeof columns>["filters"] = [
  // @ts-expect-error numeric operands retain column inference
  { columnId: "amount", operator: "gt", value: "1" },
];
const badProjection: PretableRemoteQuery<typeof columns>["projection"] = [
  // @ts-expect-error unknown column IDs do not widen to string
  "missing",
];
const badSort: PretableRemoteQuery<typeof columns>["sort"] = [
  // @ts-expect-error comparison and null order are required
  { columnId: "amount", direction: "asc" },
];
declare const handle: PretableRemoteReadHandle<{ id: number }>;
// @ts-expect-error remote handles expose no local mutation method
handle.updateRows([]);
const slot = handle.getSlot(0);
if (slot?.kind === "loading") {
  // @ts-expect-error unavailable slots have no business row
  void slot.row;
}
declare const signal: PretableRemoteSignal;
provider.open(query, "semantic-key", signal);
void [goodFilter, badFilter, badProjection, badSort];

const badGroups: PretableRemoteQuery<typeof columns>["rowGroups"] = [
  // @ts-expect-error groupSort is the sole remote ordering authority
  { columnId: "name", direction: "desc" },
];
void badGroups;

const summaryCapability: typeof provider.capabilities.summaries = {
  filtered: "same-version",
  all: "unavailable",
};
const invalidSummaryCapability: typeof provider.capabilities.summaries = {
  filtered: "same-version",
  // @ts-expect-error latest-version totals cannot be advertised as compatible
  all: "latest",
};
void [summaryCapability, invalidSummaryCapability];

if (slot?.kind === "unloaded" || slot?.kind === "loading") {
  const ordinal: number = slot.ordinal;
  // @ts-expect-error unavailable slots are not records
  void slot.row;
  // @ts-expect-error unavailable slots have no selectable record identity
  void slot.id;
  void ordinal;
}

// The factory preserves provider row/column inference and exposes only read commands.
import { createRemoteModel, type PretableRemoteModel } from "@pretable/core";
const remote = createRemoteModel(provider, {
  blockSize: 100,
  limits: { payloadEntries: 500 },
});
const inferred: PretableRemoteModel<
  { id: number; name: string; amount: number },
  typeof columns
> = remote;
remote.setQuery(query);
remote.setQuery({
  ...query,
  projection: [
    // @ts-expect-error column inference survives the public factory
    "unknown",
  ],
});
remote.setQuery({
  ...query,
  // @ts-expect-error presentation widths are not remote query semantics
  columnWidths: { name: 500 },
});
// @ts-expect-error remote read models have no local mutation surface
remote.updateRows([]);
for (const entry of remote.getSnapshot().loadedEntries()) {
  if (entry.node.kind === "leaf") {
    const name: string = entry.node.row.name;
    void name;
  }
}
const answer = remote.getSnapshot().getSummary("filtered");
if (answer.state === "ready") {
  const authority: "server" = answer.summary.authority;
  void authority;
}
void [inferred, columns];

import type {
  PretableRemoteNotice,
  PretableRemoteNotificationStatus,
  PretableRemoteWatchedSession,
} from "@pretable/core";
const watching = createRemoteModel(provider, { notifications: true });
const state: PretableRemoteNotificationStatus =
  watching.getNotificationStatus();
declare const opened: PretableRemoteWatchedSession;
provider.notifications?.watch({
  session: opened,
  signal,
  after: opened.changes,
});
const edge: PretableRemoteNotice = {
  kind: "changed",
  previous: "v1",
  cursor: "v2",
  // @ts-expect-error Notices never carry row patches
  rows: [],
};
const visible = watching.getStatus();
if (visible.state === "ready") {
  // @ts-expect-error Delivery cursors are private to the adapter and model
  void visible.session.changes;
}
void state;
void edge;
