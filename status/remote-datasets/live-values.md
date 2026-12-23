# Live values for remote datasets

By default, readers choose when to Refresh. [Ordered notifications](notifications.md)
can signal a newer version without fetching it. For automatic updates, pass
`{ notifications: true, liveValues: true }` to `createRemoteModel` from
`@pretable/core` or to the React surface's `remoteOptions`.

Use this for read-only results where values can change in place. The watch
carries positions only. A separate request costs one round trip and lets the
server send just the replacements the client needs. The server must be able
to compare two versions of the **whole authorized result** and serve reads
at the accepted version. If it cannot, use notifications and Refresh.
Editing, inserts, deletes and moves are outside the live protocol.

## Work through a grouped update

Filter to open orders, group by region then desk, order desks by descending
sum and sort orders by ID. Europe has two North orders and one South order
worth 15. A collapsed Asia group contributes 30. A closed order worth 40
counts only toward All.

| Version | North orders | North | Europe | Filtered | All |
| ------- | ------------ | ----: | -----: | -------: | --: |
| A       | a 10, b 20   |    30 |     45 |       75 | 115 |
| B       | a 10, b 25   |    35 |     50 |       80 | 120 |
| C       | a 10, b 25   |    35 |     50 |       80 | 125 |

1. At A, check b and select the two amount cells. When b rises to 25,
   return B replacements for the cached blocks containing b, North and
   Europe. Confirm unchanged blocks explicitly. Supply both B totals.
   The grid keeps displaying 20 and 75 until it can show 25 and 80 together.
   At B, b stays checked and the selected range clears.
2. At C, only the closed order changes, from 40 to 45. Confirm every
   unchanged interval, supply any separately retained groups and return
   both totals again. A newly selected range clears even on this totals-only
   change. The checkbox stays checked. An export started at B still uses B.
3. If the reader paused at A and resumed after C, prove A to C directly.
   If b later falls to 1, North drops below South. The counts still match,
   but the desk ordinals change. Return a structural refusal. Keep the last
   authorized version readable and offer Refresh.

The [orders fixture](../../packages/core/src/remote/__tests__/fixtures/live-orders.ts)
compares two fully materialized trees for this fixed query. Use that technique
as a test oracle. A production implementation can use an equivalent index or
change history. The fixture omits authentication and transport.

## Implement the provider

Keep ordinary `open`, `read`, `summary` and `release`. Add
`notifications.open`, `notifications.watch` and `liveValues.pull(request, signal)`.
See the [wire types](../../packages/core/src/remote/types.ts) and the
[query contract](provider-contract.md).

| Options            | Capabilities                       | Result                                          |
| ------------------ | ---------------------------------- | ----------------------------------------------- |
| Neither            | Any                                | Ordinary open and manual Refresh                |
| Notifications only | Both notification methods          | Watched open and notices only                   |
| Notifications only | Either method missing              | Construction error before open                  |
| Live values only   | Any                                | Ordinary open, live updates unavailable         |
| Both               | Either notification method missing | Ordinary open, live updates unavailable         |
| Both               | Watch without pull                 | Notices only, live updates unavailable          |
| Both               | Watch and pull                     | Automatic value updates after replay catches up |

These checks precede open. Never retry a denied watched open as an ordinary
open. Authenticate every operation. Enforce schema, registry, query, source
and access scope on the server. Keep query keys, tokens, session IDs and
positions out of logs and status messages.

### Bind a pull to two versions

`PretableRemoteLiveRequest<TColumns>` carries the canonical query, the
watched `base` session, a `target` position, resident `ranges`, retained
`groups` outside those ranges and requested summary `scopes`. Verify the
base session ID, query key, result token and position together. Require the
target to be a linked successor on the same stream. Never substitute the
latest position.

Return a `PretableRemoteResult<PretableRemoteLiveResponse<TRow>>`.
For a verified result, set `ok: true` and include all seven fields in
`value`.

| Field       | Provider obligation                                                                                                                                                                                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`      | Return `"verified"`.                                                                                                                                                                                                                                                                                             |
| `stable`    | Set `true` only after verifying every leaf and group ID, membership, route, sibling ordinal and exact count, including unloaded branches. Check filter, search, grouping, leaf order, aggregate order and tie breaks.                                                                                            |
| `base`      | Echo the exact watched base session.                                                                                                                                                                                                                                                                             |
| `session`   | Issue a freshly authorized, readable session with a distinct session ID, unchanged query key and root count, and the result token and `changes` from the exact target snapshot.                                                                                                                                  |
| `ranges`    | For each requested interval, return `{ kind: "unchanged", route, start, end }` only if the full payload is identical and authorized. Otherwise return `{ kind: "replace", range }` with the entire new range, including session identity and sibling count. Echo the requested end even for a short final block. |
| `groups`    | For each separately retained group, return `{ ordinal, group }` with its full record. Update every affected ancestor, including changes from uncached leaves.                                                                                                                                                    |
| `summaries` | Return one complete, server-authoritative summary per requested scope at the new session. Include scope, registry version and aggregate IDs.                                                                                                                                                                     |

All group and summary aggregates must be ready, complete and carry the
correct `remoteAggregateDefinitionKey` and server authority. Return plain,
immutable data. Missing, duplicate, extra or mismatched answers fail
validation. The client can check resident positions and provenance. Only
the server can attest to unseen positions and the accuracy of unchanged
values. A checkpoint or a list of changed IDs cannot establish stability.

Return `{ ok: true, value: { kind: "refused", reason: "structural" } }`
for a known structural change. Use `reason: "unavailable"` when the target
or proof is unavailable. A refusal contains no session or records. Return
typed failures with `ok: false` for denial, expiry or transport errors.
Make release idempotent and expire abandoned sessions.

### Replay and scheduling

Open the session and capture its position at one consistency point. Resume
strictly after `request.after`. Link each `changed` notice to its predecessor.
Send a matching `caught-up` checkpoint within 45 seconds of each start, even
under load, and every 15 seconds while idle. Use `gap` if history is lost.
Use nonempty, opaque `streamId` and `cursor` strings of at most 256 UTF-8
bytes each. Keep each encoded notice envelope within 1 KiB. Never infer
sequence from the spelling of a cursor.

If the old watch reports C during a pull to B, the next watch starts after
B and must replay through C. B → D followed by a checkpoint at D omits C.
The model reconnects from B. B → C → D and a checkpoint at D permit a
single pull to D. Reconnect delays are 1, 2 and 4 seconds. A valid checkpoint
that satisfies outstanding replay resets the retry count.

The model runs at most one physical watch and one pull, and retains one
pending target. After catch-up the first change can start immediately.
Further pull starts are at least 1,000 ms apart, including retries and
cancelled requests that reached the provider. Pause, reconnect and same-model
Refresh preserve that clock. Idle time earns no extra requests. Viewport
reads take priority and share four operation slots with pulls.

## Use the headless model

Subscribe with `model.subscribe`. Read `model.getSnapshot()` for data and
session validity, `model.getNotificationStatus()` for connection health and
`model.liveValues?.getSnapshot()` for the live controls. A status change can
leave the data reference unchanged.

- The controller exists when live values were requested. `available` reports
  capability. A missing capability leaves Refresh available.
- `pause()` cancels uncommitted work for all views and keeps the watch open.
  A committed version finishes presenting. While `paused`, show `pending`
  changes and reconnection alongside Resume. `resume()` waits for replay
  and sends no pull without a pending change. Both commands are idempotent.
- Give denial, expiry, `recovery` or feed status `"refresh-required"`
  priority over Pause. Only `recovery: "structural"` identifies a known
  structural change. Use `model.refresh()` to reopen the query. This retains
  the pause choice and breaks selection continuity even with the same token.

### Register continuing demand

Here is a headless reader for an existing live model. Call `load()` after
a successful initial `model.setQuery(query)` and after explicit replacement.
Read slots and `getSummary("filtered")` from the same snapshot in `render`.
Call `dispose()` when the reader detaches.

```ts
import type {
  PretableRemoteModel,
  PretableRemoteModelSnapshot,
} from "@pretable/core";

export function attachReader<Row extends object, Columns>(
  model: PretableRemoteModel<Row, Columns>,
  render: (snapshot: PretableRemoteModelSnapshot<Row>) => void,
) {
  if (!model.liveValues?.getSnapshot().available || !model.registerView)
    throw new Error("Live provider and view registration required");

  const view = model.registerView();
  view.setSummaryScopes(["filtered"]);
  const update = () => render(model.getSnapshot());
  const unsubscribe = model.subscribe(update);
  update();

  return {
    load: () =>
      Promise.all([
        view.demandViewport({ start: 0, end: 20 }),
        model.requestSummary("filtered"),
      ]),
    dispose() {
      unsubscribe();
      view.dispose();
    },
  };
}
```

`requestSummary` loads the current version once. Neither that call nor a
cached total creates continuing demand. `setSummaryScopes` replaces this
view's subscriptions for future pulls. Pass `[]` to withdraw them. React
registers `remoteSummaries` automatically on a live surface. The model
requests the union across attached views, including off-screen totals.
Configure only authorized, supported scopes. Use separate models for
different permissions.

Each registered view and the direct `model.demandViewport` caller own
independent requests. They share expansion, a cache and a limit of 64
distinct aligned blocks. Overlapping reads run once. Detaching a view
releases only its demand. A refused viewport keeps its previous demand.
Inspect `view.capacity` and use `view.retry()` for that view. Completion
can mean supersession. Always recheck the current snapshot for residency.

The application owns query changes, expiry timers calling `model.checkExpiry()`,
and final `model.dispose()`. Drop application-held snapshots and protected
controls on logout or scope change, even offline.

### Coordinate a renderer

A demand-only reader does not delay presentation. Renderers that retain old
frames should pass [view hooks](../../packages/core/src/remote/model-types.ts)
to `registerView`. Prepare layout privately in `prepare(candidate, signal)`.
Return synchronous `ready()`, `commit()` and `cancel()` methods. Recheck
navigation in `ready()`, install the whole frame in `commit()` and release
abandoned work in `cancel()`. Honor abort during preparation.

Call `view.presented(candidate.generation)` only after presenting the new
version and dropping references to the previous frame. In `revoke(generation)`,
immediately remove old content from sight, interaction and accessible text.
Set `deferRevocationRelease: true` if references survive revocation, then
acknowledge once released or detach. The next pull waits for every view
to acknowledge or detach. React handles these steps for its grids.

For each grid, reserve layout and selection costs with `model.createViewBudget()`
and dispose the budget on detach. Carry focus, scroll anchor and selected
row IDs across a generation change only on the same ready model with a
matching, defined `continuityId` and unchanged view budget and
`identityRevision`. Preserve expansion and honor the latest user input.
Clear any cell range on presentation, even when only totals change.
Refresh and query replacement clear both selections. Never fetch an evicted
row just because it is checked. Selected-row CSV includes eligible loaded
leaves only.

Bind copy and new exports to the displayed version. Disable actions that
cannot use that version during presentation. Never reinterpret an old range
on the new result. [Existing CSV jobs](export-jobs.md) keep their pinned
query, token and formatting. Recheck access before clipboard writes and
download. Never combine versions in a file.

## Budget and recover

- Bound decoded transport input before allocation. Size `responseBytes`
  for the whole proof. Within `ingressBytes`, allow one `responseBytes`
  buffer for preparation and one per concurrent raw response. Also allow
  two 1 KiB watch reservations during handover and room for the larger of
  the staged and displaced blocks. Settle aborted calls and iterator
  cleanup promptly. Outstanding operations retain their charges.
- Unchanged immutable entries can be shared. Replacing 100 of 5,000 cached
  entries can leave 5,000 admitted plus 100 retired until presentation.
  Allow metadata for both sessions, projections, retained groups, validation
  evidence and view state. Model limits exclude snapshots retained by the
  application. Use `model.getDiagnostics()` to inspect usage.
- Each attempt has 30 seconds from enqueue through presentation. If resident
  ranges, retained groups or requested scopes change during a pull, the
  model can request fresh evidence once. Local focus changes alone require
  no new pull. A second coverage change, failed pull, insufficient capacity,
  missing proof, replay gap or exhausted reconnects requires Refresh.
  A preparation failure leaves the valid old result intact. A stalled
  presentation after commit revokes remaining old frames and stops following.
- Expiry freezes the view. A consistency error invalidates the affected
  result. Watch and pull denials apply to the session, even after cancellation.
  A late denial of A invalidates A's pinned export while independently
  authorized B remains readable. Use a range denial only if remaining counts,
  ancestors and records remain authorized. Remove the affected branch,
  dependent summaries and uncertain selections and require Refresh.
