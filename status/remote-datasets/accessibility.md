# Grouped remote accessibility checks

**Keyboard Retry passed on published 0.24.3.** VoiceOver with Safari and NVDA with
Firefox still require human verification.

The [release verification](acceptance.md#published-packages) ran the ten
shipped browser tests in each engine. The extended local suite adds
three timed reader scenarios. The five manual paths below still need
spoken observations on each platform.

The separate offline kit for 0.24.3 uses the published packages with
extended fixtures from `f05f9dda`. Build `3a1e1b0e-4051-4dd7-a74f-632ec3a46a23`
completed the five keyboard paths in Chromium, WebKit and Firefox with
network access disabled, no external requests and no page errors.

## December 22 recheck on the 0.24.2 baseline

All 13 [remote scenarios](../../apps/bench/tests/remote-datasets.spec.ts)
passed in each of Chromium, WebKit and Firefox on macOS. The Firefox run
used the matching Playwright build after an initial launch failed because
that binary was missing. The [tested revision](acceptance.md) includes
the Retry fix that subsequently shipped in 0.24.3.
These tests assert keyboard behavior and DOM state. Actual reader speech
and focus announcements remain [open](#human-checks-still-required).

For comparison, the same fixture was built with Vite resolving
`@pretable/react` to the published 0.24.2 package's `dist/index.mjs`.
The build verified that module was included. In both Chromium and WebKit
the initial open and child range tests reached the expected loaded rows,
then failed at the viewport focus assertion after Enter on Retry. All four
assertions passed with the local handler. The published comparison used
build `d6f61338-07d7-4f2e-bb3d-8e8ea7c04e25`.

Repeating the native probes described below on the candidate showed a
busy treegrid on open and a focused Retry button on child failure. Both
engines reported a focused `generic` node after either Retry, and a focused
`gridcell` after successful navigation and collapse. Chromium reported
`Order 0` then `4`. WebKit's label was empty. Listen especially for whether
the reader conveys the return to the grid and identifies the active column.

The offline copy of the candidate passed five keyboard paths per engine
with no HTTP requests or page errors. It uses synthetic orders and can be
opened from disk. Extract the kit, open `Start.html` in the target browser
and record observations in `Results.txt`.

## Retry focus after the local fix

On December 21 the rebuilt [React surface](../../packages/react/src/remote/remote-surface.tsx)
passed all ten browser cases in each of Chromium and WebKit. The root and
range Retry buttons share a handler. When the button owns focus, it focuses
the stable viewport with `preventScroll` before the request removes the
button. The handler leaves other focus alone.

The new keyboard assertions failed on the original build in both engines.
After the fix, Enter on root Retry returned focus to the viewport and Down
focused the first store cell. Enter on child Retry also returned focus to
the viewport. Near the end of the compressed scroll range, Store 999995
kept its vertical position as Order 3999980 loaded.

Chromium and WebKit each reported a focused `generic` node after both
retries. The browser tests confirmed the focused DOM element was the
viewport. Verify what the reader announces there. The [React tests](../../packages/react/src/__tests__/remote-surface.test.tsx)
also cover focus before button removal, leaving the grid during recovery
and clicking an unfocused button with focus elsewhere.

## Browser evidence before the fix

On macOS 26.5, Playwright 1.66.0 ran the [remote suite](../../apps/bench/tests/remote-datasets.spec.ts)
against the production [orders fixture](../../apps/bench/src/remote-harness.tsx)
at `4bb83374` with the new assertions. Chromium 160.0.8195.19 and WebKit 27.2
each passed 8/8 tests. The suite checks DOM attributes, keyboard focus and
Playwright ARIA snapshots derived from the DOM. The engine probes below ran
separately. Neither probe measures screen reader speech.

Chromium's `Accessibility.getFullAXTree` exposed a busy read-only treegrid
on initial load and a polite status region. After normal loading, the focused
gridcell was Order 0. Collapsing returned focus to its parent cell (count 4).
When the read failed, Tab focused Retry. After activating it, only the root
web area reported focus. The root-level Retry also left no focused control.

WebKit Inspector's `DOM.getAccessibilityPropertiesForNode` reported a busy
“Store orders” treegrid and a polite status. The probe used `DOM.getDocument`
and `DOM.querySelectorAll` for `body, [role], button, :focus` at each step.
During child loading the focused element had role `generic`. On success and
after collapsing, a gridcell reported focus. Its label field was empty,
so verify the spoken cell value with VoiceOver. On failure, Option+Tab
focused the button labelled Retry. After Enter on either root or range
Retry, the DOM active element was the body and no sampled accessibility
node reported focus. This samples WebKit's tree on the fixture, without
testing Safari's platform bridge.

- The busy root had a header, unknown count and no body rows. After failure
  the toolbar exposed Retry. Opening the session yielded 1,000,001 rows
  including the header.
- Expanding Store 0 added four loading gridcells before Store 1. The tree
  stayed usable. Moving down from the Order column produced the status
  “Loading row 2.” The first child is body row 2, ARIA row 3 including the
  header. Completion focused Order 0, level 2, first of four. Collapse
  restored focus to the parent column. Escape and leaving the grid each
  prevented a late response from moving focus.
- At the scroll endpoint Store 999999 was sibling 1,000,000 of 1,000,000.
  Its fourth child, Order 3999999, had ARIA row index 1,000,005.
- Failure kept focus on the viewport. Four error rows exposed one Retry
  button and the status “Could not load row 2. Retry available.” The suite
  verified keyboard activation and recovery of the rows.

On this Mac plain Tab skipped Retry and Detach grid in WebKit (6/8 on the
original suite). It also skipped a native button between two inputs. Option+Tab
reached all three buttons. The tests use that shortcut on macOS WebKit only.

### Original failure

After Enter on the failed range's Retry button, the button disappeared and
`document.activeElement` became `document.body` in both engines. It remained
there one second after Order 0 appeared. The next Tab reached Detach grid.
Reverse traversal returned to the viewport. **Keyboard focus was lost after
Retry**, even though all four orders loaded. Reproduce with the failure path
below.

Both buttons originally called the model directly.
The [navigation hook](../../packages/react/src/remote/use-remote-navigation.ts)
can recover a detached cell. It tracks no equivalent target for a removed
button. In both engines a click listener saw the focused button still
connected, then a mutation observer saw it removed with focus on the body.
This happened for both root and child failures.

## Repeat the browser checks

From the repository root with frozen dependencies installed, run
`pnpm exec playwright install chromium webkit firefox`, then
`pnpm --filter @pretable/app-bench build` and
`pnpm --filter @pretable/app-bench exec vite preview --host 127.0.0.1 --port 4197 --strictPort`.
In another terminal use this temporary config for all three engines.

```sh
mkdir -p temp
cat > temp/remote-ax.config.ts <<'CONFIG'
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "../apps/bench/tests",
  outputDir: "./remote-ax-results",
  use: { baseURL: "http://127.0.0.1:4197" },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
    { name: "firefox", use: { browserName: "firefox" } },
  ],
});
CONFIG
pnpm exec playwright test --config=temp/remote-ax.config.ts remote-datasets.spec.ts --reporter=list --workers=1
```

## Direct reader scenarios

The local fixture offers three timed scenarios. All three passed in all
three engines using the Playwright clock. The tests navigate by keyboard through
Refresh to Retry and exercise a 20-second pause between expansion and
entering the first loading row. Together with the ten existing cases,
the rebuilt suite passed 13/13 tests per engine. These results verify
fixture behavior. The spoken output still requires a reader.

For a separate offline rehearsal on macOS, the same production bundle
was opened from disk with network access disabled. Chromium, WebKit and
Firefox 162.0 completed the five paths below, including Escape during
loading. The online fixture tests also covered leaving with Tab. These
automated checks used the Playwright clock for the delayed responses.

## Human checks still required

- [ ] VoiceOver with Safari on macOS
- [ ] NVDA with Firefox on Windows

For each pair record the date, revision, OS, browser and reader versions,
keyboard settings, actual speech, focus destination and verdict per step.
Use the reader's interaction or focus mode so arrow keys reach the grid.

1. **Failed open.** Open [root failure](http://127.0.0.1:4197/?remote=1&reader=root-failure).
   Listen for loading and headers. Verify no invented rows. The first open
   fails after five seconds. Tab through Refresh to Retry and press Enter.
   Verify focus returns to the viewport. Record the announcement and press
   Down to verify the first store is reachable.
2. **Failed range.** Open [child failure](http://127.0.0.1:4197/?remote=1&reader=branch-failure).
   Tab past the export controls to the viewport. Use Option+Tab if Safari
   skips buttons. Press Down to reach Store 0 (level 1, first of 1,000,000,
   ARIA row 2). Press Right to expand, Right to move to Order, then Down
   to enter the loading row. Complete this sequence within 20 seconds of
   expansion. The request times out after 30 seconds. Reload if necessary.
   After Down, listen for loading and the failure five seconds later.
   Focus should stay in the viewport. Tab to Retry and press Enter.
   Verify focus returns to the viewport. Record the announcement and the
   destination of the next Tab.
3. **Successful range.** Open [child success](http://127.0.0.1:4197/?remote=1&reader=branch-success)
   and repeat the same sequence. Five seconds after Down, expect focus
   in the Order column on Order 0 (level 2, first of four, ARIA row 3).
   Leave focus there. Ten seconds later the fixture collapses Store 0.
   Verify focus returns to its Order cell and the group is collapsed.
4. **Cancellation.** Reload child success twice. On separate attempts
   press Escape or Tab during the five seconds after entering the loading
   row. Check that neither completion nor collapse steals focus.
5. **Last row.** Open the [unmodified grid](http://127.0.0.1:4197/?remote=1)
   with all groups collapsed.
   From the viewport press Control+End (Command+End on Mac) to reach Store
   999999 (level 1, 1,000,000 of 1,000,000, ARIA row 1,000,001). Expand with
   Enter, then repeat the End shortcut. Verify Order 3999999 (level 2, fourth
   of four, ARIA row 1,000,005). Record how the reader reports both positions.
