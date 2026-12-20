# Task 13 — full-result CSV export

An application opts in by passing a `PretableRemoteExportAdapter` alongside its
range provider. A model without the adapter has no `exportJob`. The adapter
authenticates every operation. The application must implement delivery outside
the grid, for example through a same-origin authenticated download endpoint.

```ts
const model = createRemoteModel(provider, { exportAdapter });
await model.setQuery(query);
const job = model.exportJob!;
const unsubscribe = job.subscribe(() => renderJob(job.getSnapshot()));
await job.start({
  idempotencyKey: crypto.randomUUID(),
  registryVersion: query.registryVersion,
  columns: ["region", "customerLabel", "amount"],
});
```

Use a fresh key for each new export. The controller freezes the accepted session
and ordered column configuration. An identical repeated start coalesces.
A conflicting key or a second start during an active job rejects. Use
`job.retry()` for a failed transport operation and `job.cancel()` to request
server cancellation. Acknowledgement can report completion if it won the race.
Only offer `job.download()` on a ready job. Use the creation time and an
application-safe description of the originating view to distinguish it from
the current grid. Keep the raw query key, result token and session IDs out of
logs, download URLs and diagnostics.

Call `unsubscribe()` on detach. The model owner calls `model.dispose()` to stop
local tracking. Neither operation cancels a server job. A same-scope query
change or Refresh preserves the original request. Source or authorization
replacement clears protected controls before provider cleanup. A session-wide
denial from the adapter also revokes a matching active or retiring grid view.
A different result opened since the export began remains intact.

## Bounds and recovery

- One controller tracks one job and up to 256 subscribers. Metadata has separate
  limits from the range cache. It admits at most 1,024 distinct columns. Column
  IDs, registry versions, idempotency keys, job IDs and filenames each allow 256
  UTF-16 code units. Session IDs and result tokens allow 4,096 each, and the
  query key allows 65,536. The transport must bound incoming bodies before decoding.
- Status polling waits one second between responses and pauses for explicit retry
  after 300 polls. Create and status allow two transient retries with minimum
  delays of 250 ms and one second. A 30-second operation deadline includes
  backoff. Abort does not release a transport slot until settlement. There is
  one physical slot per adapter method. Cancel and download need explicit action.
- Artifact expiry permits a new explicit start with a fresh key. If the server
  cannot pin the requested version at creation, Refresh is required. The
  controller never fetches missing grid ranges or substitutes a newer result.
  Root counts describe sibling groups and cannot estimate export progress.

## Orders reference backend

`createOrdersExportJobs` is an in-process conformance fixture. It uses one
authorized orders dataset per service. The provider verifies the session,
query, revision, registry and projection, then materializes matching leaves
in server group and sort order within one synchronous read. The provider
retains a bounded copy independently of the browsing session. A revision
change or session release after capture cannot change the CSV.

The default service retains up to 16 jobs, including terminal jobs, for 60
seconds from creation. Idempotency lasts for this retention period. The
provider separately limits sessions and pins to 16 resources and 5,000 stored
rows by default. The worker reads 64 rows at a time (maximum 100). It writes
a header and then individual records to an application-owned store. The test
store limits total UTF-8 content to 1 MiB. Partial output is private and is
discarded on failure or cancellation. Completion releases the pin. Expiry,
authorization loss and service disposal remove stored artifacts.

The server registry permits ID, region, customer label and amount. Tenant and
raw customer keys are excluded. Unknown serializers and fields are refused.
CSV uses CRLF records, delimiter-aware quoting, optional BOM, formula protection
for text and numeric output for genuine negative numbers. Empty results retain
the header. The grid receives metadata and a delivery acknowledgement only.

A production implementation needs durable, tenant-scoped job and artifact
storage shared across processes. Atomically bind the idempotency key to the
authorized principal, immutable request and pin. Use a transactional snapshot
or durable materialization, a bounded worker queue, streaming storage with
backpressure and atomic publication of complete artifacts. Recheck permissions
on every operation including delivery, enforce per-tenant quotas and clean up
pins, partial files, completed files and keys on expiry even after restarts.
The [hosted example](../../apps/website/lib/remote-demo/hosted.ts) uses a separate immutable dataset and signed, browser-bound receipts. It regenerates a bounded CSV on download. See [Grouped remote data](../../apps/website/content/docs/server-data/remote-grouped.mdx) for the demo limits.

## Evidence

The grouped fixture checks exact leaf order across multiple branches, including
typed group keys and an excluded tenant. A separate 10,000-row test raises
the fixture row limits and compares every exported ID with an independent sort.
The headless model keeps one resident group, zero resident leaves, the same
snapshot and exactly one provider range read. This measures model residency.
The test process also hosts the reference backend and output oracle.

Run the core remote tests, website provider suite and existing React window and
CSV suites. This independent task leaves the Task 9b timing gate open. Tasks 10
through 12 and 14 still cover integration with the React grid and loaded exports.

## Using exports with change notifications

A model can opt into both features with
`createRemoteModel(provider, { notifications: true, exportAdapter })`.
The feed cursor stays with the watcher. A notice leaves the current job,
version and viewport untouched. Explicit Refresh starts a new watch when
the replacement root is ready. A previous CSV keeps its original result.

On a scope change or active session denial, the model clears the download
action before aborting the old feed. Both snapshots reflect the new state
when export observers run. A late session denial from a retired feed or
read can still invalidate its matching CSV. Match session ID, query key
and result token together. A newer result, watch or export survives that
late denial. Delivery always requires the application's authorization check.

If a same-scope query exceeds the metadata budget, the last accepted rows
can remain visible as stale. The refused query leaves no trusted scope for
the next replacement. Clear the old view before notifying CSV observers,
even when there is no previous query to compare. The replacement must show
an empty loading view until the new root is accepted.

The source and authorization cases in `model.test.ts` check every grid
publication. The matching cases in `notification-model.test.ts` read the
grid from inside the CSV observer and attempt an immediate download. Before
the fix, both callbacks could see two old rows. With the fix they see no
rows, the old download never reaches the adapter, and the new result loads.

The combined regression cases live in
`packages/core/src/remote/__tests__/notification-model.test.ts`. Local
integration of the two draft heads passed 484 core tests, 33 orders
provider and export tests and 116 React notification, CSV and windowing
tests. The build, API report and public consumer type checks passed.
These checks leave the independent Task 9b timing gate open.
