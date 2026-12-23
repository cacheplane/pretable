# Following live values in a grouped remote grid

**Approved design · December 23, 2026 · baseline 0.24.3**

A reader following an order should see its amount and the totals change
together without losing keyboard focus or scroll position.
Keep [explicit Refresh](2026-12-18-live-remote-updates-design.md)
as the default. Even applications using [ordered notifications](../../../status/remote-datasets/notifications.md)
today would need to opt in separately with a compatible provider.

Limit this to read-only managed results with stable positions. Inserts,
deletes, moves and writes wait. Local grids and application-managed flat
windows keep their behavior. Saved views remain deferred.

## Agreed direction

| Decision           | Reader experience                                                                                                                                                                       |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opt-in live values | Follow changes automatically only when the provider proves stable membership, order and counts. Keep explicit Refresh as the default.                                                   |
| Pause and Resume   | Pause holds the displayed values. Resume catches up to one verified version. Structural changes require Refresh.                                                                        |
| Row selection      | Keep selected row IDs across verified value changes, including collapsed and evicted rows. Clear selected cell ranges when the new values appear. Refresh and query changes clear both. |
| Frequency          | Start at most one live value request per second per model, including retries. Combine a burst into the latest verified target. Idle models make no periodic value requests.             |

The example below covers the reader experience. The remaining sections
describe [provider requirements](#what-the-server-must-confirm),
[scheduling](#update-frequency), [recovery](#recovery-and-access),
[controls](#reader-controls), [selection](#selection-and-copy) and
[acceptance checks](#acceptance-evidence-needed).

## View behavior

| Question                      | Proposed behavior                                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Who controls Pause?           | All views on a model share Pause. Keep collecting notices while paused.                                                                                      |
| How does navigation continue? | Keep expanded groups, focused row and column and the latest scroll anchor across verified value changes.                                                     |
| What about totals?            | Require a complete value for each configured scope. A view with both scopes publishes both together. A filtered-only view never needs authority to read All. |

## What counts as one update

Filter to open orders, group by region then desk and sort leaves by ID.
Europe has two orders on North and one on South. Asia is collapsed with
one open order worth 30. A closed, authorized order worth 40 contributes
only to All.

| Version | North orders | North sum | South sum | Europe sum | Filtered | All |
| ------- | ------------ | --------: | --------: | ---------: | -------: | --: |
| A       | a 10, b 20   |        30 |        15 |         45 |       75 | 115 |
| B       | a 10, b 25   |        35 |        15 |         50 |       80 | 120 |
| C       | a 10, b 25   |        35 |        15 |         50 |       80 | 125 |

With focus on b, the grid must never show 25 alongside 75. The same totals
must appear if North is collapsed during the change. Opening North later
must return b at 25. If desks sort by sum descending, this change still
qualifies. A fall in North's sum below 15 would require Refresh.

Now let the closed order rise from 40 to 45 at C. The visible rows and
Filtered stay as they were at B. All becomes 125. This is still a real
version change. An export started at B retains B's token.

Select order b and the amount cells for a and b. At B the checkbox for
b remains checked and the amount range disappears. If the reader selects
that range again before C, it clears again at C even though only All changed.
If the reader pauses at A and resumes after C, both totals and the amount
change in one step. The range clears once.

### What a reader can do

| Action                         | Display                    | What happens next                                                                |
| ------------------------------ | -------------------------- | -------------------------------------------------------------------------------- |
| Pause while inspecting b at A  | Paused · Resume · Refresh  | Keep 20, 75 and 115 together. No background value requests.                      |
| B and C arrive while paused    | Paused · Updates available | No cell changes. The reader can still open groups at A.                          |
| Resume after replay catches up | Updating · Pause · Refresh | Request A to C once. The next accepted frame shows 25, 80 and 125.               |
| An order moves to another desk | Refresh required · Refresh | Keep C readable while valid. Explain that the order or grouping changed.         |
| Refresh succeeds               | Checking for updates       | Establish a fresh result, clear selection and wait for the new watch checkpoint. |

This example assumes the server certifies the whole A to C transition.
If it cannot, leave A intact and offer Refresh. Never infer a change in
membership from a notice alone.

## How to obtain B

| Approach                                   | Trade-off                                                                                   |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- |
| Automatically reopen on each change        | Reuses Refresh, which clears selection and may leave children and totals loading.           |
| Push patches through the watch             | Saves a round trip. Replay carries protected values, potentially for many unloaded rows.    |
| **Pull one bounded answer after a notice** | Keeps the feed small. Costs a round trip and requires the provider to compare two versions. |

The bounded pull lets the grid ask about just the data it holds. Providers
that cannot supply the following guarantees can keep offering Refresh.

### Compatibility with today's watch

| Configuration                                             | Behavior                                                                              |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Neither option enabled                                    | Use ordinary open and manual Refresh. No subscription or pull.                        |
| Notifications only, no valid watch                        | Preserve the existing construction error before opening a session.                    |
| Notifications only, valid watch                           | Show Updates available on a notice. Neither notices nor checkpoints fetch values.     |
| Live values only, or both requested without a valid watch | Use ordinary open with the feed off. Show Live updates unavailable and offer Refresh. |
| Both requested, valid watch but no pull                   | Use watched open and notice-only behavior. Indicate live values are unavailable.      |
| Both requested and supported                              | After replay catches up, follow stable values until paused or recovery is required.   |

A valid watch implements both open and watch. The fallback is new only
for requests that set the live option. Keep the [existing error test](../../../packages/core/src/remote/__tests__/notification-model.test.ts)
for notification-only callers. Detect missing capabilities before opening.
Never retry a denied watched open through ordinary open.

The provider can continue using its existing transport. Ordered notices
carry positions only. A checkpoint confirms replay up to its cursor. Neither
that checkpoint nor a list of changed IDs certifies stable ordering.

### Proposed integration

Keep the [existing notification option](../../../packages/core/src/remote/model-types.ts)
and its status union unchanged. See the [provider reference](../../../status/remote-datasets/live-values.md) for the implemented API.

- Require both `notifications: true` and `liveValues: true` on the model.
  Never turn on a subscription from `liveValues` alone. With a missing or
  false notification option, show that live updates are unavailable and
  keep ordinary browsing and Refresh. A notifications-only provider keeps
  its existing watch without automatic pulls.
- Add optional `provider.liveValues.pull(request, signal)` alongside
  [notifications](../../../packages/core/src/remote/types.ts). Supporting it
  promises the replay guarantees below. Return either a verified transition,
  a refusal requiring Refresh or a typed error. A refusal carries no rows
  or new session. Use a specific structural reason only if certified.
  Use a generic recovery message for missing evidence or service failure.
- Expose an optional `model.liveValues` controller when requested. Its
  stable status snapshot reports availability, pause choice, pending work
  and recovery state. `pause()` and `resume()` are idempotent. Keep
  `model.refresh()` as the command for reopening the same query
  without continuity. Use the existing model subscription. A status-only
  change must leave the data snapshot reference unchanged.
- Reuse [PretableRemoteUpdates](../../../packages/react/src/remote-updates.tsx)
  for both model ownership modes. Mounting a second toolbar must not
  subscribe to the provider again. Include the new option in
  [React model identity](../../../packages/react/src/remote/use-remote-model.ts).
  Changing opt-in replaces an internally owned model. Pausing never does.
  On an external model, the application owns setup, expiry and disposal.

### Provider proof

For a provider prototype, start from a small versioned orders fixture with
two independently materialized queries. Compare the complete ordered
sequence of identities, paths and child counts at A and B on the server.
Use that comparison as an oracle for testing a faster provider proof.
Do not require production providers to scan every row on every change.
If they cannot certify stability cheaply, they can decline the pull.
The grid can validate the returned evidence for its cache. Only the
provider can guarantee the positions of records the grid has never seen.

### What the server must confirm

- Authenticate every call. Bind the request to the exact source, access
  scope, canonical query including schema and registry, base session ID,
  result token, stream and base position. Name the target contiguous cursor.
  Return a fresh readable session with its token and that exact position
  from one committed snapshot. Cursors are opaque delivery positions.
- Certify across the **entire authorized result** that leaf and group IDs,
  membership, routes, sibling ordinals and exact counts survive the change.
  Check search, filter, grouping, leaf sort, aggregate group sort and ties,
  including unloaded branches. Equal counts alone cannot establish this.
- Send the bounded list of resident ranges with the request. For each exact
  route and half-open interval require either explicit confirmation that
  the whole payload is identical at B or a complete replacement at B.
  Reject omissions, duplicates, extra ranges and identity mismatches.
  Cover retained group records outside ranges too. Replace every affected
  resident ancestor aggregate even for changes outside the cache.
- Validate definitions, provenance and completeness for every requested
  aggregate and summary. Take the union of scopes registered by attached
  views and explicit headless demand, including off-screen totals. A cached
  answer or a past one-shot `requestSummary` does not establish continuing
  demand. Recheck the union on attach, detach and configuration changes.
  All views on a model share one authorization scope. Use separate models
  for different permissions. Missing, partial and extra results fail
  admission. Discard unused A summaries. Resolve every later miss against B.

### Update frequency

Measure the interval between actual starts of `provider.liveValues.pull`
on a monotonic clock. One shared clock covers every attached view, every
target and the single allowed coverage retry. A first eligible change can
start immediately. The next start must be at least 1,000 ms later and
must wait for the previous attempt to settle and any outstanding view
handover to finish. A cancelled attempt that reached the provider counts.
Cancelling a queued attempt before dispatch consumes no interval.

Keep one pending target. While waiting, replace it with the newest
contiguous position. A request already in flight keeps its original target.
Additional notices cannot postpone the next eligible start indefinitely.
Recheck ownership, eligibility, replay and the target at dispatch. Never
accumulate unused intervals or issue a catch-up burst when a tab wakes.
Pause, Resume, watch reconnect, Refresh and query replacement on the same
model cannot reset the clock. A new query or explicit Refresh discards
the old target. A live swap keeps the obligation to replay any newer
notice received during the pull.

| Elapsed time | Example event                                    | Expected action                         |
| -----------: | ------------------------------------------------ | --------------------------------------- |
|         0 ms | B becomes eligible                               | Start the first pull.                   |
|       150 ms | C arrives while B is in flight                   | Remember C. Keep showing A.             |
|       400 ms | B commits                                        | Display B and resume the watch after B. |
|       600 ms | Replay confirms C then D, with a checkpoint at D | Keep only D pending.                    |
|       999 ms | No further changes                               | Keep B displayed.                       |
|     1,000 ms | All views have presented B and a slot is free    | Start one pull to D.                    |

If the previous handover ends at 1,400 ms, start at or after 1,400 ms.
The next eligible start is then at or after 2,400 ms. The limit applies
only to automatic value pulls. Explicit Refresh, watch traffic, scrolling,
keyboard navigation and export jobs keep their existing scheduling rules.

### During a pull

1. After replay catches up, coalesce linked notices to one target. Keep A
   usable while staging B privately. Give viewport work priority. Capture
   the resident ranges, retained groups, projection and summary requests.
   If the required evidence changes, discard B and retry once against
   current demand. A lease or recency change alone only requires checking
   local admission again. Never use the [cache epoch](../../../packages/core/src/remote/cache.ts)
   alone to trigger another network request.
   Refresh, query replacement or disposal supersedes the pull.
2. Recheck ownership, access, expiry, coverage and capacity before publishing.
   Swap generation, session, token, cursor, cache, topology, summaries and
   feed status in one observable change. Invalidate outstanding A reads
   and summary requests and reissue still-needed demand on B. Release unused
   sessions. Late successes cannot populate B.
3. Keep the old watch through staging. If it advances beyond the target,
   retain the pending indication. Retire it at the swap and resume strictly
   after B's cursor once it closes. Replay covers commits during handover.
   Ignore exact duplicates. On disconnect or predecessor mismatch abandon
   staging and use existing bounded recovery before pulling again.
4. Allow one physical watch, one pull and one pending target. Reserve a
   shared read slot while fetching. Start physical pulls at least one
   second apart, including retries. Disable the scheduler's automatic
   transient retries for this operation. Hold charges through settlement,
   including after cancellation. Give each attempt one 30-second deadline from enqueue
   through presentation. Use a monotonic clock and check at each boundary,
   even if a background tab delays a timer. Do not renew it on progress.

### Viewport work across the version change

In 0.24.2 a [pending block](../../../packages/core/src/remote/viewport-reads.ts)
can still be waiting for a timer. Cancelling only the provider's in-flight
requests would let that timer start an old read on a new session.

Today's model has a single viewport. For live mode, give each attached
view its own demand owner and keep a separate owner for headless calls.
Charge owner records and waiters to the model. Keep one accepted viewport
and at most one deferred intent per owner. Combine the accepted block keys
into one deduplicated set with a **shared** 64-block ceiling. Admit an
owner's replacement atomically. If it cannot fit, preserve the previous
set, report the capacity refusal to that owner and allow explicit Retry.
A rejected request never becomes a deferred intent. Resolve a caller
when its own blocks settle or its demand is superseded. On detach, remove
only that owner's demand and settle its waiters. Cancel a block only when
its last owner leaves. Prioritize focused blocks in demand order before
ordinary visible blocks. One view scrolling must never cancel a still
needed read in another.

1. **While showing A**, keep serving navigation from A. Give keyboard
   and visible reads priority over a new pull. If an A response adds a
   resident block outside the proof, apply the coverage retry rule above.
   If only the anchor or focus moved, rebuild the affected frame using the
   latest intent without asking the server again.
2. **At the swap**, capture each owner's accepted viewport and deferred
   viewport intent from the [model](../../../packages/core/src/remote/create-remote-model.ts).
   Retire A's timer, staged keys, scheduled replay and queued or active
   reads. Resolve each A waiter once as superseded. Within one generation,
   continue waiting for shared overlapping blocks as today. A completion
   is never evidence of residency. Validate generation, block
   key and request identity before a callback can dispatch, publish or
   remove a pending entry. An old operation that ignores abort keeps its
   physical permit until settlement.
3. **On B**, recompute addresses for each owner's valid intent against B's
   projection. A deferred intent takes precedence once admissible. Drop
   collapsed demand. Share one new read per missing block among overlapping
   requests. Retain the 64-block admission limit, eager dispatch for at
   most four blocks and immediate keyboard priority. For larger viewports,
   yield after four starts or after a start reaches 2 ms of work in that
   batch. Respect the scheduler's shared limit of four active operations.
   Never start a second queue for live reads.

Refresh, query replacement, disposal and session denial cancel the handover
without transferring demand. The manual window path owns its own requests
and remains outside this protocol.

### When another change arrives during handover

The [watcher](../../../packages/core/src/remote/notification-watch.ts) can
signal updates before its first checkpoint. Track replay eligibility
internally for each watch attempt, independently of toolbar text. Keep
the displayed position, the latest contiguous cursor and at most one
known position the successor must reach. Compare opaque cursors by equality.

The existing notification contract allows coalesced commits. Live-capable
providers must additionally preserve every previously emitted boundary
when replaying the same stream. They may combine changes before first
delivery. Once C has been reported, replay starting at B must include C
or report a gap. A provider unable to do this stays on explicit Refresh.

| Event                                                | What the reader sees      | Required evidence                                                                                          |
| ---------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------- |
| A reports B, then reports C while B is pending       | Updating, still showing A | Preserve C as the last known position on A's stream.                                                       |
| B passes admission                                   | Updating, showing B       | Retire A. Start the successor on the same stream strictly after B.                                         |
| Successor reports caught up at B without replaying C | Reconnecting, showing B   | Acknowledge no progress. Recover from the last verified cursor and keep the obligation to reach C.         |
| Replay includes C, possibly followed by D            | Updating, showing B       | Verify every link through C and the checkpoint for the latest contiguous cursor. Pull once to that target. |
| History is unavailable or recovery is exhausted      | Refresh required          | Stop automatic pulls. Keep the valid version readable.                                                     |

Carry this obligation through pause and reconnect. Until C is encountered,
each replay edge after B is provisional. For example, B → D and a checkpoint
at D still omit C. On an early checkpoint, mismatch or disconnect, discard
the provisional progress, keep C required and resume from B. Charge the
failed attempt to the existing retry budget. Only after replay has crossed
C may later links advance the resume cursor. Never skip a link based on
the lexical order of tokens. A new query or explicit Refresh owns its own
consistency point. Follow the existing bounded reconnect and close deadlines.

### A full cache

At 5,000 admitted entries, share only immutable entries confirmed unchanged
and authorized at B. Each [range](../../../packages/core/src/remote/types.ts)
carries session identity. Rebuild the enclosing range and validation evidence
for B. Previously issued A snapshots must remain unchanged.

Reserve the [serialized preparation workspace and raw response](../../../packages/core/src/remote/create-remote-model.ts)
and account for both session records, the old watch and the successor's
reservation. Only one watch may physically run. If the old iterator ignores
abort, retain its charge through settlement. Never borrow that credit twice.

Stage replacement blocks within reserved response and ingress bytes, bounding
decoded input before allocation. Charge lists, evidence and both projections
under the shared metadata, topology and view limits. Check the resulting
entry count and payload bytes before committing.

An old layout frame can reference the entire A snapshot. Budget for every
distinct live payload, even outside the visible rows. Before commit reserve
enough of the existing ingress allowance for the larger of the staged B
payload and the A-only payload that will remain reachable. Charge any
simultaneous raw input separately. At commit transfer that reservation to
the retired A payload as B replaces A in the cache. Keep retired metadata,
layout and topology charged in their own pools. Count shared immutable
objects once. Replacing 100 of 5,000 entries leaves 5,000 admitted and
up to 100 retired entries charged separately. Release retired credit only
when all controlled references have been dropped after presentation,
detach or revocation. Neither a timeout nor hiding a view frees memory
on its own. If either side of the transition cannot fit, discard B before
publication and require Refresh.

### Recovery and access

A gap, structural change, incomplete proof, pull timeout, exhausted retry
or insufficient room to stage the update stops automatic updates with
**Refresh required**. A refused viewport alone stays local to its owner. Keep A
readable while valid. Expiry freezes its view. A consistency failure
invalidates the affected result.

Only local coverage changes get the one automatic restage attempt. If the
provider cannot serve the requested position, declines the proof or fails
the pull, fall back to Refresh. Do not silently request a newer position.
Watch reconnects use the existing 1, 2 and 4 second backoff with the
45-second watch timeout. Reset the reconnect count only after a valid
checkpoint that fulfills any outstanding replay obligation.

Handle denial before ignoring obsolete callbacks. A session denial of A
during staging cancels B and purges A. Treat pull or watch denial as
session-wide. Publishing B requires fresh authorization for its entire
result, including shared entries. After that boundary a late denial of A
still invalidates [exports pinned to A](../../../status/remote-datasets/export-jobs.md)
but leaves independently authorized B intact. Match session ID, query key
and result token together.

On a current range denial stop following until explicit recovery.
Invalidate dependent staging and pending reads. Evict the
range, descendants and affected summaries. Clear related focus, accessible
text, cell ranges and selected IDs, including evicted IDs whose membership
is uncertain. On logout or scope change clear all protected state, including
job controls, even offline. If the provider cannot guarantee that remaining
counts and ancestor aggregates are still authorized, require a session
denial. A range error from an obsolete read has no authority over B.

### What the grid can display

Every attached view prepares a matching [layout frame](../../../packages/react/src/remote/remote-read-adapter.ts)
before the model commits B. While layout yields, keep A's spacer, rows,
summaries, hit targets and accessible text together. Bind copy and export
to the displayed frame. A detached view releases its reservation. If a view
cannot prepare before the pull deadline, abandon B and require Refresh.

Pause applies to the whole model. Before commit it discards B and leaves
A visible. Once B commits, finish presenting B and prevent the next pull.
Resume coalesces all verified notices, subject to replay and rate limits.
Refresh keeps the reader's pause choice on the same model. Denial and
expiry take precedence over Pause.

At commit, present the prepared frame in each view as a unit. React roots
can render at different times. Until each has displayed B or detached, keep
the remaining A frames charged and subject to immediate revocation, disable
actions that cannot use their displayed version and block another pull.
If presentation stalls through the deadline, invalidate the remaining A
frames and require Refresh. Never queue another version behind B.

Keep a continuity ID per model, shared only across verified live changes.
Refresh, query replacement, access loss and model replacement break that
continuity, even with identical tokens. Check the owner, continuity ID
and identity revision before carrying focus or selected IDs forward.
This works even when React skips intermediate renders. If A is followed
by Refresh and then a verified swap before the next render, A's selection
must stay cleared. A pointer or keyboard action during staging takes
precedence over any captured focus or anchor.

## Reader controls

Keep status, Pause or Resume, and Refresh together above the viewport.
Reserve the width of the longer button label. Allow the whole control
group to wrap at narrow widths. Never add controls inside a scrolling row.

| Status           | Reader experience                                                                           |
| ---------------- | ------------------------------------------------------------------------------------------- |
| Live · Pause     | The watch has caught up. Pause cancels staging and keeps watching for changes.              |
| Paused · Resume  | Keep reading A. Resume pulls through the latest contiguous notice once caught up.           |
| Updating · Pause | Newer notices are pending. Keep the last accepted values visible until each swap.           |
| Reconnecting     | Keep any pending indication and pause choice. A gap overrides Resume with Refresh required. |

While paused, show **Paused** even if the watch has newer data. Show a
pending indication beside Resume and keep any recovery warning visible.
After a swap while following, show **Checking** until the new watch reaches its checkpoint.
If the previous watch already reported another change, keep **Updating**
visible instead. A notice alone cannot prove replay has caught up. Announce
the start of a burst once and suppress repeated progress announcements.
Always announce a change that requires action.

### Focus and recovery

Use a single persistent action button for Pause and Resume. Keep its DOM
identity and keyboard focus when its label changes. Refresh remains a
separate action. Resume while reconnecting records the choice and waits
for a valid checkpoint. Resume without pending changes sends no pull.
Pause stops automatic value requests only. Navigation, explicit Retry and
authorized exports still use the displayed result.

Resolve competing states in this order.

1. **Session access denied** clears the protected view and its controls.
   If a retiring control, grid cell or the viewport itself owns focus,
   move focus to the persistent, non-sensitive status container with
   scrolling suppressed. This covers the interval after Retry has moved
   focus to the viewport. Otherwise leave focus alone.
2. **Expired or Refresh required** overrides any pending or paused label.
   A range-only denial purges just the affected data and dependent state
   as defined in [recovery and access](#recovery-and-access). Keep other
   authorized rows available. If a removed row owned focus, return focus
   to the retained viewport. Leave focus on an unaffected row or viewport.
   If Pause or Resume owned focus, move it to Refresh before removal.
   Retain the pause choice through recovery. A gap cannot be dismissed by
   pressing Resume. Keep a focused Refresh button mounted and guard repeat
   activation while the replacement is in progress.
3. **Paused** takes precedence over normal activity. Surface connection
   trouble alongside it. Reconnection alone never resumes a paused model.
4. **Following** shows the current activity. When recovery finishes, a
   newer notice always takes precedence over an earlier success message.

As in the [0.24.3 Retry handler](../../../packages/react/src/remote/remote-surface.tsx),
check the active element immediately before moving focus. Never move it
from outside the content being retired. If the toolbar itself unmounts,
the enclosing application owns focus recovery. Announce changes in the
existing polite region. Preserve navigation, selection, copy and export
feedback when a feed event arrives in the same turn. Keep sensitive
session identifiers, positions and row values out of status messages.

Preserve expansion, focused ID and column. Remeasure changed content and
retain the latest top visible ID and pixel offset within scroll bounds.
Honor newer input. Keep Refresh reachable and announce status changes
politely without announcing each cell. Existing CSV jobs keep their original
query, version and formatting subject to authorization and pin expiry.
New jobs capture the displayed version. Recheck access at delivery.

### Selection and copy

The [React selection hook](../../../packages/react/src/remote/use-remote-selection.ts)
currently resets on a generation change. Carry row IDs only across an
explicitly verified live handover. Use the latest selection in each view
at presentation, including changes made while the request was running.
The whole-result proof covers evicted IDs without uploading the selection.
Do not fetch a row just because it is selected. Select all still applies
only to loaded leaves in expanded groups.

| Event                                                                                       | Selected row IDs                            | Selected cell range                                         |
| ------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------- |
| Notice, Pause, reconnect, failed proof or cancelled pull while the same valid frame remains | Keep                                        | Keep while the range remains valid                          |
| Verified version presented, including a totals-only change                                  | Keep                                        | Clear with the old frame                                    |
| Explicit Refresh or query replacement, even with the same result token                      | Clear                                       | Clear                                                       |
| Authorization lost                                                                          | Purge affected or uncertain IDs immediately | Remove affected selection and protected content immediately |

Focus and range selection are independent. When the range clears, retain
the focused cell if still authorized. Announce “Cell range cleared because
values were updated” once if a range existed. Do not replay that message
after a later notice. A copy initiated on A uses A's complete authorized
values. Never apply the old coordinates to B or silently change a range
copy into a row copy. Recheck access before writing to the clipboard and
cancel an unfinished copy on access loss. A fresh range selection on B
survives late A cleanup. Selected-row CSV continues to include only eligible
loaded records.

## Acceptance evidence needed

The [0.24.3 baseline](../../../status/remote-datasets/acceptance.md) passed
the release browser tests, calibrated scrolling and 10,000-cycle checks.
Human speech and focus observations with NVDA/Firefox and VoiceOver/Safari
remain outstanding for both the baseline and live updates. See the
[validation record](../../../status/remote-datasets/live-validation.md).

### Controls and compatibility

- Exercise all option combinations with ordinary, watch-only and live
  providers. Count opens, watches, pulls and releases. Re-render with an
  equivalent options object, change opt-in, mount a second toolbar and
  unmount under StrictMode. Check that the headless status agrees with
  each toolbar and unchanged configurations never issue extra requests.
- Activate Pause and Resume using both Enter and Space. Verify focus,
  scroll position and the next Tab stop. Disconnect during Pause, resume
  before replay completes, then deliver a gap. Expect focus on Refresh if
  the retiring button was focused. Repeat with focus on a grid cell and
  outside the grid. Neither should be stolen while authorized.
- Deny the session with focus on Refresh. Check that protected content and
  controls disappear together and focus lands on safe status text.
  Repeat during a pending root or child Retry while the viewport owns
  focus, then after Tab has left the grid. For a range-only denial, test
  a focused descendant and an unaffected sibling separately. Race an export completion
  and keyboard navigation with a notice. Check both announcements and
  ensure automatic updates never move focus back after the user leaves.

### Selection and frequency regression cases

- Use a fake monotonic clock to replay the timing table. At 999 ms there
  is one start. At 1,000 ms there are exactly two, targeting B then D.
  Repeat with a delayed completion, two views and a background timer that
  wakes several seconds late. Assert no simultaneous pulls and no idle polls.
- Deliver 100,000 linked changes while paused. Resume after a checkpoint
  and verify a single pull to the last version. Pause again during staging,
  then resume before one second elapses. A late success may neither publish
  prematurely nor bypass the start limit. Test the same boundary on a
  coverage retry, a queued cancellation and a same-model Refresh.
- With b checked and a range active, compare A to B, B to C and A directly
  to C. Confirm the range clears exactly once per affected presentation.
  Change the checked row before B is ready and verify the newest choice
  wins. Collapse, evict, reopen and reselect. Assert no selection-driven
  requests and no stale range copy. Refresh with the same token and confirm
  both selections clear. Test denial while a copy is pending.

### Scheduler regression cases

Use a controlled clock. Prime the first 100 of 5,000 entries, request all
50 blocks twice and move focus to rank 4,999 before the timer fires. Hold
the focused read. Commit B while the other 48 missing blocks are staged.
Run A's timer and deliver its obsolete response after B requests the same
key. Expect one focused dispatch per version, no late A dispatch, no lost B
entry and no unresolved caller. Repeat with A filling a previously missing
block just before commit. Require a new proof before displaying that block
on B. Change coverage again during the retry and expect Refresh required.

Repeat at four and five blocks, at 64 and 65, on collapse and disposal,
and with four physical operations ignoring abort. Confirm no fifth permit
is issued. Exercise Pause immediately before and after commit on two views.
Delay presentation beyond the deadline in one view and verify stale
actions and accessible content disappear. Run the existing manual window
and eviction tests unchanged.

Use two disjoint views, then overlap them and detach one while the other
holds the same key. Verify independent completion, no missed fills and
one physical read per shared block. Try a combined 65th block. Require
an owner-local refusal and continued progress for both admitted viewports.
At full residency replace 100 entries while delaying the second root.
Verify all 100 old payloads remain charged until its last A reference
drops. Repeat with insufficient retirement space and verify A stays intact.

### Consistency and recovery

Compare every synchronous publication and rendered frame against independent
fresh queries pinned to A and B. Compare IDs, ranks, values, counts, ancestors
and totals, then evict and reread changed and untouched ranges. Exercise
excluded-only changes, missing evidence, equal-count moves, delayed reads,
commits during handover, duplicate edges, gaps, disconnects and revocation.
Deliver B → D and a checkpoint at D when C is required. Expect a restart
after B, then replay B → C → D and verify one pull to D. Repeat the
omission to exhaustion and verify Refresh is required.
Deny a range during staging and deliver B late. Verify no purged data,
selection, focus or accessible text returns. Check pause and resume, anchor
displacement, announcements and pinned exports across the swap. Test a
sustained stream and a stalled watch handover. Select two records and evict
one, then compare a verified swap, Refresh and denial. Force React to skip
the Refresh render, delay layout by multiple frames and trigger export
during that delay.

Start each summary case from a fresh A.

- Attach an All view during a filtered-only pull. Restage once with both
  scopes and present B in both views.
- Begin with both scopes. Detach the only All view while preparing.
  Restage with Filtered only. Deny A after B commits but before the
  remaining view presents it. Check that A vanishes, B stays authorized
  and every retired reservation is released.
- Attach All during the first pull and detach during its retry. Expect
  Refresh required with no third pull. Separately exercise a provider
  authorized for Filtered alone and verify All is never requested.

Repeat at 1 million and 100 million logical leaves with fixed cache limits,
100- and 1,000-row blocks, 10,000 expansion and eviction cycles and bursts
of 100,000 notices. Client work must scale with residency and viewport demand.
Retain the [8 ms processing gates](../../../status/remote-datasets/publication-budget.md).
Report frame cadence, heap, charged bytes, requests, update latency and
fallback rate separately from network delay. Include a full-cache run
that succeeds and an over-budget run that publishes no partial change.
