# P4 · Live remote updates

**Reviewed design · December 18, 2026**

**Product decision** — Show an update notice and let readers press **Refresh**. A reader comparing two orders
can finish that comparison without losing their place. If hands-free operation
is essential, decide how automatic version changes affect selection, focus,
scroll anchoring and update frequency before planning implementation.

This extends the [grouped remote design](2026-11-19-remote-datasets-design.md)
and [live updates research](https://github.com/cacheplane/pretable/blob/5dfac8185a5291e26d46b228f823a5fcce39573e/docs/research/2026-12-12-live-updates-and-pivots.md).
The implementation reference is the [remote model at 9d4c3297](https://github.com/cacheplane/pretable/tree/9d4c32971fd261da4541a49d293e1a555dbe0468/packages/core/src/remote).
That checkout has headless session, cache, scheduling and summary machinery.
The interaction and export requirements below also apply to the planned
remote surface and job adapter. Their integration tests require those features.

## What the reader sees

An application explicitly enables change notifications on a managed remote
model with a compatible provider. Other models retain their current behavior.
A small status beside Refresh occupies reserved toolbar space outside the
scroll viewport. It never inserts a row, moves focus or shifts summary cells.

| Example                     | What the reader can do                                                          |
| --------------------------- | ------------------------------------------------------------------------------- |
| Checking for updates        | Browse the accepted result during opening replay or reconnection.               |
| Watching for updates        | Continue reading. The feed has caught up through its latest checkpoint.         |
| Updates available · Refresh | Finish comparing or exporting the displayed version. Refresh when ready.        |
| Refresh required            | Automatic recovery stopped. Refresh opens a new result.                         |
| Refreshing…                 | The previous result is labelled stale until a replacement is accepted.          |
| Access denied               | Protected content and actions are removed. The application must restore access. |

Announce a change once in a polite live region. Keep the update notice visible
during reconnect with a secondary “Reconnecting” label. Required refresh,
expiry and access failure take precedence over an update notice. An expired
result shows only previously authorized cached data with unresolved positions
unavailable. A feed gap alone leaves same-version reads usable while valid.
Neither condition silently opens another result. Refresh remains keyboard
accessible, stays focused if activated there and announces success or failure.

## Provider contract

Add an optional provider capability for ordered notifications and an explicit
model opt-in. Reject unsupported opt-in before opening. Preserve the shape of
ordinary opens. Extend the strict validators and wire accounting for opted-in
opens only. With `notifications: true` the model calls the provider's optional
`notifications.open` for every session, including Refresh. It uses ordinary
read, summary and release methods with the base session fields. The cursor
belongs to the controller and never appears in row snapshots.

```ts
type Position = { streamId: string; cursor: string };
type WatchedSession = PretableRemoteSession & { changes: Position };

type Notice =
  | { kind: "changed"; previous: string; cursor: string }
  | { kind: "caught-up"; cursor: string }
  | { kind: "gap" };

type WatchRequest = {
  session: WatchedSession;
  after: Position;
  signal: PretableRemoteSignal;
};

type Notifications<TColumns> = {
  open(
    query: PretableRemoteQuery<TColumns>,
    queryKey: string,
    signal: PretableRemoteSignal,
  ): Promise<PretableRemoteResult<WatchedSession>>;
  watch(request: WatchRequest): AsyncIterable<PretableRemoteResult<Notice>>;
};
```

A watch failure, including startup failure, is a terminal error result.
Validate each result before use. Route session denial from any invoked
attempt through the revocation check **before** filtering obsolete attempts.
A watch has no range, so conservatively handle any range denial on this
channel as session denial. Ignore other obsolete results. Active expiry and
consistency errors go to the session controller. Transient failures, timeouts,
unexpected cancellation and transport exceptions use bounded reconnect.
Other protocol errors require Refresh. Adapters must report denial and expiry
explicitly, never as thrown transport errors.

The application adapter owns transport. Each invocation addresses a single
stream and verifies transport routing before yielding. No socket, credentials
or event contents enter query identity. The backend authenticates every open,
subscription, replay and renewal. Bind the stream to source, authorization
scope, canonical query and semantic registry. A query includes filter, sort,
grouping and projection. The controller also binds each attempt to acceptance
generation, provider session ID, result token and a unique attempt owner.
A stream ID or cursor never grants access.

**Opening guarantee.** The provider obtains the result and starting position
at one consistency point. All changes through that position are reflected in
the result. Every subsequent commit that could affect an authorized visible
answer must cause a notice or a gap. This includes unloaded or collapsed
branches, membership, aggregate ordering and the authorized all-rows summary
even when the changed leaf fails the filter. Never announce activity outside
the authorized scope. A backend unable to meet these guarantees omits the
capability. Never obtain a current cursor in a separate call after opening.

**Ordering.** Positions are opaque and unique within a stream. The result token
identifies readable data. The cursor tracks delivery only. Subscribe strictly
after the open cursor once the validated root publishes, including a proven
empty root. Replay to a server checkpoint, emit caught-up at that position,
then continue live without a gap. Repeat caught-up as a heartbeat at least
every 15 seconds during idle periods. A provider may coalesce commits into one
contiguous edge. No event carries rows, keys, counts or aggregate deltas.

1. Begin in Checking with the open position and a clear change flag. Keep the
   last accepted edge only. Ignore an exact duplicate of that edge.
2. Accept a changed edge only when its predecessor equals the last contiguous
   cursor and its successor differs. Advance the cursor and set the flag once.
   Further changes advance private state without publishing more row snapshots
   or repeating the announcement. A caught-up marker must equal that cursor.
   It ends recovery and never clears the change flag.
3. On a predecessor or checkpoint mismatch, abandon that attempt. Ignore its
   remaining ordinary messages. Resume from the last contiguous position.
   Never sort tokens, skip ahead, buffer a missing suffix or infer order from
   database revision numbers. An explicit gap, unknown stream, malformed
   message or expired replay history stops watching and requires Refresh.
4. Treat unexpected completion, transport errors or 45 seconds without a
   valid advancing edge or checkpoint as loss. Retry after 1, 2 and 4 seconds
   using a cancellable clock. Use that same budget for mismatches. Require
   a checkpoint within 45 seconds of each connection so endless replay cannot
   prevent recovery. Reset the budget after a valid checkpoint. On exhaustion
   show Refresh required. A transport reconnect never calls model retry or
   refresh. Typed provider expiry and denial follow the rules below.

## Resource and lifecycle ownership

A single controller per model owns at most one physical watch, one outstanding
iterator read, a single pending start for the newest accepted generation and
one timer for the next deadline or retry. A continuous watch has its own permit
outside the four physical range operations. It cannot consume a range permit.
Use pull-based delivery and bounded adapter buffering. Overflow returns a gap.
After at most 64 messages yield to pending commands and viewport work.

Require plain data, nonempty identifiers up to 256 UTF-8 bytes each and at
most 1 KiB per wire message before admission. Charge retained positions,
attempt context, pending start and timer to the existing metadata budget,
and transient input to ingress. Share already charged session references.
Reject an invalid watched open before publication. If the watch cannot fit
after publication, stop and require Refresh without discarding valid rows.
No event log, per-branch subscriptions or third data view. Diagnostics expose
only state, counts and charged bytes. Keep identifiers and query values out
of telemetry, persistence and accessibility text.

Expose status through a separate read-only observation on the remote model.
Publish generation and status together with a root replacement. A feed-only
transition must leave the immutable data projection and layout revision intact.
Start, cancel and check deadlines outside render and snapshot reads. On
replacement or disposal invalidate the owner before aborting and closing the
iterator. Recheck ownership after awaits and reentrant calls. Keep its permit
and charge until settlement. After 45 seconds waiting for a stuck close, drop
pending automatic starts and require Refresh. No replacement watch can start
until the old one settles. Disposal releases observers and timers immediately,
never publishes again and releases remaining resources on settlement.

### Refresh and version handover

Follow [session start and revocation](https://github.com/cacheplane/pretable/blob/9d4c32971fd261da4541a49d293e1a555dbe0468/packages/core/src/remote/session.ts)
and [root admission](https://github.com/cacheplane/pretable/blob/9d4c32971fd261da4541a49d293e1a555dbe0468/packages/core/src/remote/create-remote-model.ts).

1. At explicit Refresh or accepted query replacement, retire the old watch,
   cancel timers and invalidate pending navigation. Clear selected IDs and cell
   ranges once at start, even for an unchanged token. Preserve column settings
   and compatible expansion intent. Restrict a retiring view to stale display.
2. Open the new result with its own cursor. For an unchanged query require a
   fresh consistency point covering commits already notified before Refresh.
   Stage the root under the shared two-view budgets. Validate exact counts,
   ranges, identity, position and capacity before publishing anything new.
   A failed open or admission leaves any still-authorized old view stale with
   Refresh required. Never restore selection or claim the feed is caught up.
3. Atomically replace the root, display extent, session and starting position.
   Discard prior routes, summary values and drill-through bindings. New
   summaries may load independently under the new token. Render pending or
   unavailable until they arrive. Reapply compatible expansion by stable ID
   only as ancestry is confirmed. Recompute viewport demand from the new
   projection. Clear the old change flag and enter Checking.
4. Subscribe from the new cursor. A commit between open and publication is
   replayed, even if the old watch missed it. A later Refresh supersedes all
   earlier candidates. No old success, timeout or reconnect can mark the new
   result as watched or changed.

For same-query Refresh capture the top visible row ID, its ancestor IDs,
display rank and pixel offset within the row. At the first replacement layout
use the same visible ID if resolved, otherwise its nearest resolved visible
ancestor, then the old rank clamped to the new extent. Clamp the offset to
the chosen row height and scroll bounds. An empty result starts at zero.
Respect newer scroll input. Never fetch extra branches, expand a collapsed
group or jump again when a missing ID later loads. A different query starts
at the top.

### Access, expiry and exports

- A result expiry freezes its view and stops the feed. A consistency failure
  purges the invalid result. A replay gap alone has no authority to expire a
  valid result. Use typed session errors for these distinct outcomes.
- On source or authorization change, purge protected controller and UI state
  immediately, even for a rejected replacement. Include data, intent,
  measurements, summaries, drill-through, notices and protected job controls.
  Require the host to signal logout or identity change independently of the
  stream. A disconnected stream cannot establish continued permission.
- Report session denial through the session controller even from an invoked
  attempt superseded by reconnect. A retiring denial can purge only its exact
  still-owned stale view. An obsolete owner cannot erase a newer result.
  A range denial follows existing targeted eviction including descendants
  and affected summaries. Feed denial is session-wide. Drop grid-owned
  references before notification. Applications must discard their own copies.
- New drill-through and export requests use the currently accepted query and
  token. An existing job retains its original version, registry, ordered columns
  and serialization settings across notices and Refresh. Export all matching
  leaves in server order regardless of expansion. Check authorization at start,
  status and download. If the pin expires, require a new explicit export after
  Refresh. Never substitute newer data or imply a hidden job was cancelled.

## Compatibility and scope

Manual windows retain application-owned `windowGap`, `datasetKey`, contiguous
offsets, spacers and eviction behavior. Managed remote views retain sparse
routes, global display ranks and viewport-only status slots. No feed event
invalidates measurements, moves a scroll anchor, changes focus, touches P3
history or requests a range or summary. Local and manual modes never allocate
a watcher. Automatic following, row patches and writes are outside this scope.

## Validation plan

Use a fake clock, a scripted pull iterator and a deterministic two-version
provider. Record each published snapshot and each rendered frame, including
states visible to synchronous subscribers. Keep the fixture independent of
network timing.

| Version | Europe     | Asia       | Filtered sum | All sum | Full CSV IDs |
| ------- | ---------- | ---------- | -----------: | ------: | ------------ |
| A       | a 10, b 20 | c 30       |           60 |     100 | a, b, c      |
| B       | b 25       | a 10, c 30 |           65 |     105 | b, a, c      |

Order groups by key descending and leaves by ID ascending. An excluded,
authorized leaf worth 40 contributes only to All. Expand Europe, collapse
Asia, select a and b and start export A. Move a and change b in one commit.

1. **Coherence.** Deliver the change before subscription, during replay and
   live in separate runs. The displayed counts stay 2/1 and the visible rank
   count stays four until Refresh. After replacement counts are 1/2 and three
   ranks are visible once expansion resolves. Verify every ready value,
   drill-through request and group sum against its owning version. Delay old
   and new summaries in reverse order. Reject any frame with mixed provenance.
   Include an empty root and an excluded-leaf-only change affecting All.
2. **Recovery.** Script p → q, duplicate p → q, missing q → r, then r → s.
   Assert restart after q, replay through s and one announcement. Repeat
   with disconnect before the marker, late events, wrong marker, expired
   replay, invalid input, idle timeout and retry exhaustion. Assert exact
   clock delays, one permit and no implicit root opens. Verify a stalled
   iterator and ignored abort cannot multiply watches or publish after disposal.
3. **Handover.** Pause Refresh after the new consistency point. Inject another
   commit, then finish staging and prove the new watch reports that change.
   Race two Refresh commands, same-token reopen, query replacement, capacity
   refusal and failed root. Check selection clears once per replacement,
   stale data remains labelled, and obsolete callbacks cannot reopen a branch.
4. **Protection.** Inject logout while offline, active and retiring session
   denial, range denial, result expiry and an invalid cross-scope replacement.
   Check protected references, accessible text, diagnostics, jobs and late
   callbacks. Verify export A completes with A's order after B publishes,
   export B uses B's order and a revoked or expired job never yields a link.
5. **Bounded work.** Compare 1, 1,000 and 100,000 fixed-width notices with
   no viewport change. Require constant retained state after settlement,
   zero extra range and summary calls, one change announcement and zero
   data projection revisions. Exercise maximum-size messages, one-byte
   overflow, metadata refusal, adapter overflow and a viewport command
   during a burst. Reconcile accounting after close and disposal.
6. **Window and browser gates.** Run the [existing regression matrix](2026-11-19-remote-datasets-design.md#required-windowing-regression-matrix)
   unchanged plus the React remote-window compatibility controls. In a real
   grouped viewport test nonzero scroll, variable heights, keyboard focus,
   reveal, pointer hits and real viewport intersection before and after a
   burst. Verify no jump or new rows on notice. With sufficient surrounding
   rows to avoid scroll clamping, anchor on the Europe header and expect
   that same loaded root ID and offset on Refresh. Repeat on a and b with
   Europe resolved but its children delayed. Expect Europe both times, no
   later jump when b loads and Asia still collapsed. Test the clamped-rank
   and empty fallbacks, live-region behavior and zero subscriptions in
   local/manual cases.

Before shipping, require all six groups to pass against the integrated remote
surface. Capture the event trace with synthetic identifiers, frame assertions,
resource high-water marks and test revisions. See the [implementation and verification record](../../../status/remote-datasets/notifications.md)
for the current coverage and dependencies.
