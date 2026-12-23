# Ordered notifications for grouped remote results

The [P4 design and validation plan](../../docs/superpowers/specs/2026-12-18-live-remote-updates-design.md)
uses explicit Refresh. An update means the displayed result may have a newer
version. A reader can keep inspecting the accepted version while it is valid.
No notice changes a row, selection, expansion or summary. No notice starts a
new query or a background export.

For automatic changes on a read-only grid, see [Live remote values](live-values.md).
That mode requires a separate opt-in and a provider that can verify a complete
version change. The notification-only behavior below remains the default
when you enable just `notifications`.

## Integration

A provider may implement `notifications.open` and `notifications.watch` in
addition to its ordinary methods. The application owns the transport. Use
the model for the lifetime of a single grid and place the control in reserved
toolbar space above the viewport. The host still owns viewport demand,
expiry checks, query changes and model disposal.

```tsx
import { createRemoteModel } from "@pretable/core";
import { PretableRemoteUpdates } from "@pretable/react";

const model = createRemoteModel(provider, { notifications: true });
await model.setQuery(query);

function Toolbar() {
  return <PretableRemoteUpdates model={model} />;
}
```

Headless consumers subscribe with `model.subscribe` and read
`model.getNotificationStatus()`. A notice can wake a subscriber without
changing the reference returned by `model.getSnapshot()`. Compare that
reference before doing layout work. A host should discard its own old
snapshots and clear protected controls on logout or permission loss.
`acceptedGeneration` identifies the displayed root even while command
generation advances. `refreshState` distinguishes a pending replacement
from unrelated viewport refusals.

The provider must bind each feed to its authenticated query. Return a
result token and position from the same committed snapshot. Yield a linked
sequence of authorized changes strictly after the requested cursor. For
example, a stream starting at `p` could yield the following values.

```ts
yield { ok: true, value: { kind: "changed", previous: "p", cursor: "q" } };
yield { ok: true, value: { kind: "caught-up", cursor: "q" } };
```

Repeat the checkpoint at least every 15 seconds while idle. When replay
history is unavailable, return an explicit `gap` notice. Use a terminal
typed error result for denial or expiry. Stop on abort and settle pending
reads and cleanup. Database or transport failures must never turn a
permission denial into a retry. Keep credentials, query keys, stream IDs
and cursors out of logs. Bound the adapter's receive buffer and decoded
messages separately. Signal a gap on overflow.

One physical watch can be open. Its 1 KiB ingress reservation and the
estimated metadata for each outstanding subscription are charged against
the model limits. Two response buffers must still fit. A refused watch
leaves accepted data intact with Refresh required. A stalled close blocks
further physical subscriptions. A provider that ignores cancellation can
hold its charges until it settles. A change flag survives reconnect. A
checkpoint alone cannot clear it. Only explicit replacement establishes
a new starting position.

## Validation record

Validated against grouped model base `9d4c3297` with Node 24.20.0 and
pnpm 10.12.1. The tests use synthetic positions and two grouped versions.

- The watcher tests cover 1, 1,000 and 100,000 linked notices, one change
  publication per burst, deadlines, replay mismatches, duplicate edges,
  malformed inputs, cancellation, late denials and cleanup.
- The model tests check exact root handover, old and new summary scopes,
  unchanged data references during a notice, expiry before replay, old
  callbacks, loss of access, refusal, and release of reserved bytes.
- The renderer tests verify same-token measurement reset, ancestor fallback,
  clamped rank and empty views. The React tests exercise the real model,
  focus, polite announcements and failure states.
- Local suites passed 419 core, 203 renderer, 163 layout and 31 focused
  React tests. The changed packages passed type checks. Both public
  type-test projects, API reports and focused lint passed.
- The existing Chromium windowing and eviction suites passed all 10 cases.
  The development server emitted duplicate requests in two website checks.
  Running the same suite against the local production build passed all
  eight server-data tests with the original request-count assertions.

For a browser check, build the workspace dependencies and run
`pnpm exec vite --host 127.0.0.1` from the repository root. Open
[/scripts/remote-notifications.html](../../scripts/remote-notifications.html)
at that server. This small host connects the production model, toolbar
and layout adapter. It renders its own viewport buttons and uses a
synthetic in-memory feed.

1. Expand Europe, click order a and press U. In Chromium, 1,000 changes
   left the scroll offset at 260 px, the focused order at 109 px within
   the viewport and the read count at two. Pointer hit testing still
   returned the focused button.
2. Scroll to 373 px, five pixels into order a. Press Enter on Refresh.
   Version 1000 opened at 325 px, five pixels into Europe, with focus on
   Refresh. Load children. Order b appeared without another scroll change.
   Starting directly on Europe at 325 px also preserved the offset.
3. Expire replay. The live region reports only “Refresh required”. Scroll
   away and use Reveal Europe. Verify the header intersects the viewport.

## Integration gates still open

The base branch has no integrated remote React grid or full-result server
export adapter. The browser host above covers the actual toolbar, model and
layout without claiming those integrations. Verify result-scoped selection,
drill-through and captured-version jobs on the integrated surface before
release. An existing export must keep its original query, token, column
order and formatting, with permission checked again at delivery. Exercise
revocation and expired pins there. Keep the stacked PR in draft until the
base lands and main-targeted CI runs.
