# @pretable/ui

## 0.38.8

No changes in this release.

## 0.38.7

No changes in this release.

## 0.38.6

No changes in this release.

## 0.38.5

No changes in this release.

## 0.38.4

No changes in this release.

## 0.38.3

No changes in this release.

## 0.38.2

No changes in this release.

## 0.38.1

### Patch Changes

- Five header fixes. End-aligned labels keep clear of the filter and menu buttons in right-to-left text however the direction was set; before, only a `dir` attribute counted, and the CSS `direction` property left up to 6px of the label under a button's hit area. In a sorted column too narrow for its arrow, the arrow is no longer drawn underneath a button: it is hidden while the buttons show. On touch the buttons always show, so there a sorted column too narrow for the arrow shows no arrow. The last column's label now stops the same distance from the buttons as every other column's. In a grid whose columns mirror in right-to-left text, the buttons' hit areas now mirror too, so they no longer reach over the label. With several columns sorted, each arrow's priority number now sits beside it on every page; a CSS reset that makes `svg` a block used to push the number below the arrow. ([#726](https://github.com/cacheplane/pretable/pull/726))

- Write the product name as "pretable" in error messages, type comments and package READMEs. ([#726](https://github.com/cacheplane/pretable/pull/726))

## 0.38.0

No changes in this release.

## 0.37.2

### Patch Changes

- A header label never runs under the hit area of a filter or menu button, so a tap or click on any of the label sorts. Before, up to 6px of it did. The label's room now comes from the hit areas themselves, which keep their size, so a label that only just fitted may end in an ellipsis while the buttons show. In a column with no room left, the label is not drawn at all. End-aligned labels in right-to-left text are clear of the buttons too. ([#722](https://github.com/cacheplane/pretable/pull/722))

- A row can no longer grow without end and hang the page. Content that fills its cell, such as an editor with a validation error or a custom renderer with `height: 100%`, fed the row's current height back into the next measurement, so text painting even a fraction of a pixel past its line made every pass taller. Whether that happened depended on the page's font and browser. Such a row now takes the height its content needs, and comes back down when the content gets shorter. It does not shrink while a cell in it is being edited. ([#722](https://github.com/cacheplane/pretable/pull/722))

  Wrapped rows are also measured again when their layout moves after the grid rendered: when a transition on a column's width ends, including the near-zero one a common reduced-motion reset gives every element, and when a web font finishes loading. Both used to leave rows at the wrong height for good.

## 0.37.1

### Patch Changes

- Header filter and menu buttons no longer cover the label. On right-aligned columns they sit on the label's empty side, and in any column a label without room truncates while they show. Two buttons in a column under 52px now stay inside it instead of reaching over the next header. The header's left pinned seam lines up with the body when columns are pinned on both sides. Pivot detail dialogs centre themselves when a CSS reset in a cascade layer, such as Tailwind's preflight, zeroes dialog margins; an unlayered reset still wins. ([#716](https://github.com/cacheplane/pretable/pull/716))

- On touch screens, grid controls have hit areas up to 44px and at least 24px, except two header buttons in a column under 48px, which share its width. Boolean cells and disabled controls keep their drawn size. Fields use at least 16px text so iOS does not zoom, tool panel rows are 44px tall, and Excel's compact rows are 24px. Popovers open upward sooner on touch, and one taller than the room above scrolls instead of losing its top. A new `--pretable-control-border` token gives fields, pickers and checkboxes a 3:1 border in every shipped theme. A custom theme should define it to reach 3:1; without it, fields keep the `--pretable-rule` border they had. ([#716](https://github.com/cacheplane/pretable/pull/716))

## 0.37.0

### Minor Changes

- Add `rowSelectionColumn.eligibility` to matching checks on complete local tables. Keep unavailable records in report totals, explain disabled checkboxes and read eligible counts on the grid and each group. Saved changes remove checks from newly unavailable rows. Rows that become eligible again start unchecked. ([#711](https://github.com/cacheplane/pretable/pull/711))

## 0.36.0

### Minor Changes

- Add opt-in local batch editing to Pretable and PretableSurface. Review up to 16 cell changes together, resolve conflicts and confirm hidden edits before saving. One Undo or Redo replays the whole batch. Reports, copy and exports use saved values throughout the session. ([#707](https://github.com/cacheplane/pretable/pull/707))

## 0.35.0

### Minor Changes

- Enable `rowSelectionColumn.groupSelection` on complete local grids to check matching records inside closed groups. Shift+Space toggles checks independently of expansion and cell selection. Selected CSV waits until every checked record is visible in the report. Existing checkbox behavior stays the same by default. ([#703](https://github.com/cacheplane/pretable/pull/703))

## 0.34.0

### Minor Changes

- Enable `rangeEdit.fillHandle` alongside `rangeEdit.fillDown` to drag one selected cell down over up to 15 destinations in a local grid. Release to review, then confirm the changes. One Undo restores the edited values. Existing grids keep their current pointer behavior by default. ([#700](https://github.com/cacheplane/pretable/pull/700))

## 0.33.0

### Minor Changes

- Enable `rangeEdit.fillDown` to review and copy the top selected value to up to 15 cells below it in one editable column. A single Undo restores the changed cells. The local history controller checks the source and every destination before publishing the fill. ([#697](https://github.com/cacheplane/pretable/pull/697))

## 0.32.0

### Minor Changes

- Apply one value to a selection in a single editable column on a complete local grid. Opt in with `rangeEdit` and history to review the selection, validate every target and undo or redo the whole change in one step. ([#692](https://github.com/cacheplane/pretable/pull/692))

## 0.31.0

### Minor Changes

- Add Quick Filter for complete local tables. Search authorized display text across columns, combine terms with existing column filters, and keep matching totals separate from all-input totals. The React toolbar shares space with Find. Excel export checks permissions for every active filter input, including custom text providers. ([#689](https://github.com/cacheplane/pretable/pull/689))

## 0.30.0

### Minor Changes

- Add Find to complete local tables. Opt in with an explicit list of searchable columns, then move between matching cells without changing filters, selection or totals. Custom cells can supply safe display text. ([#686](https://github.com/cacheplane/pretable/pull/686))

  All three themes provide four new CSS variables for styling matches and the current result.

## 0.29.0

No changes in this release.

## 0.28.0

### Minor Changes

- Export a complete local table or applied pivot to a single Excel worksheet. The optional `@pretable/react/excel` adapter previews the authorized report, prepares typed values and totals in a dedicated worker, and checks access again before download. ([#680](https://github.com/cacheplane/pretable/pull/680))

## 0.27.0

### Minor Changes

- Compare up to four measures side by side in a local pivot. Add, reorder, and remove measures in Pivot settings, then open any value or total to see which records contributed. Headless applications can use `buildMulti` on an existing pivot session. ([#677](https://github.com/cacheplane/pretable/pull/677))

## 0.26.0

### Minor Changes

- Group related columns under nested headings. Readers can collapse a group to key columns and navigate the header levels with the keyboard. Headings follow column widths, order and pinning, and summaries stay aligned with visible data. ([#674](https://github.com/cacheplane/pretable/pull/674))

## 0.25.0

No changes in this release.

## 0.24.3

No changes in this release.

## 0.24.2

No changes in this release.

## 0.24.1

### Patch Changes

- Keep keyboard focus in pivot details while paging and announce the new record range. Show readable filter descriptions that distinguish lists from individual values, preserve spaces and wrap long values in details. When you return from Table, rebuild the last applied pivot with current data and filters. Changing the model, column IDs or types, or access scope clears the remembered settings. ([#650](https://github.com/cacheplane/pretable/pull/650))

## 0.24.0

No changes in this release.

## 0.23.0

No changes in this release.

## 0.22.0

### Minor Changes

- Add opt-in local pivots with row, column and grand totals and read-only drill-through. Authorize a complete local dataset with a scope store, then use `createPivot` on the model or pass `pivot` to `Pretable` or `PretableSurface`. React includes a settings panel, keyboard navigation and paged details. ([#640](https://github.com/cacheplane/pretable/pull/640))

## 0.21.0

### Minor Changes

- Add opt-in filtered and all-input summary rows with independent engine or keyed server authority. Core exposes cached raw summaries, reference-counted scope leases, and effective aggregate column metadata. React adds typed summary formatting, explicit completeness and stale/loading/error states, and read-only summary tables aligned with the grid. UI styles the summary region without adding totals to selection, clipboard, or CSV output. ([#622](https://github.com/cacheplane/pretable/pull/622))

## 0.20.3

No changes in this release.

## 0.20.2

## 0.20.1

## 0.20.0

### Minor Changes

- The default `pretable` theme is now frameless: no container border, radius or shadow. The header rail is lighter, its resting underline is a hairline, and row rules and the selection tint are one step lighter. While the viewport is scrolled, the sticky header separates from the rows under it with a shadow; `@pretable/react` publishes `data-pretable-scrolled` on the scroll viewport at `scrollTop > 0` to key it. ([#605](https://github.com/cacheplane/pretable/pull/605))

  The token contract grows from 50 to 54: `--pretable-frame`, `--pretable-radius-frame`, `--pretable-rule-header`, `--pretable-shadow-header`. If you author your own theme, declare all four. An undeclared token resolves to nothing, so a custom theme that draws a frame today loses it until it sets `--pretable-frame`, and `--pretable-radius-frame` now owns the container corner while `--pretable-radius` rounds only popovers and chips. Excel and Material are visually unchanged.

## 0.19.0

### Minor Changes

- Finish editor adoption of the component kit. Text, number, enum and date ([#588](https://github.com/cacheplane/pretable/pull/588))
  fields resolve TextInput; multiline fields resolve the new native Textarea
  slot. Number steppers and date month buttons resolve IconButton. Preserve
  forwarded refs, native props, handlers and ARIA/data hooks in replacements.

  Correct enum identity and clearing. Explicit choices retain their canonical
  value even with duplicate labels; ambiguous typed labels/values require a
  choice. Empty queries can commit null. Custom parsers receive canonical value
  text for an explicit choice and query text for typed input.

  Composition keys retain native behavior. Shift+Tab commits left and Shift+Enter
  up, including when controlled rows acknowledge a save later; cancelled or
  replaced sessions ignore stale acknowledgements. Multiline plain Enter remains a newline. Calendar navigation now browses
  without changing the draft: Enter accepts an intentionally navigated date,
  while Tab/blur commit the typed/current value. Date inputs expose a complete
  grid-popup combobox contract.

  Preserve editor error/focus/pending styling after kit adoption, prevent error
  messages from squeezing fields sideways, and complete disabled and forced-color
  calendar/action states. Upgrade React and UI together for the new site hooks.

- Add PretableOverlayProvider for an explicit popup container. Place the grid ([#588](https://github.com/cacheplane/pretable/pull/588))
  and portal host in the same CSS scope to preserve custom tokens, direction
  and live theme changes while escaping the grid's clipping viewport. The
  provider does not copy trigger styles. Without a provider, popups still use
  body; a provider with a null target defers popup content until attachment.

  Track nested portal ownership for outside presses. Sibling Selects close one
  another, clicks inside nested lists preserve the parent dialog, and trigger
  toggles work without hiding outside pointer events.
  Keep Select and header popups anchored when live scope or layout changes move
  their trigger, including delayed portal attachment.

  Rename the listbox active marker from data-active to data-pretable-active.
  Update custom selectors and upgrade the React/UI packages together. Complete
  disabled option styles and forced-colors active-option/checkbox state pairs,
  including selected-disabled options and checked/mixed disabled checkboxes.

## 0.18.0

### Patch Changes

- The kit's field and its checkbox, and the fourteen controls in the grid rebuilt ([#585](https://github.com/cacheplane/pretable/pull/585))
  on them.

  `PretableTextInput` is an `<input>` and `PretableCheckbox` a
  `button[role="checkbox"]`, with `PretableTextInputProps`,
  `PretableCheckboxProps`, `PretableTextInputComponent` and
  `PretableCheckboxComponent` alongside them and `TextInput` and `Checkbox` slots
  on `PretableComponents` — `components={{ TextInput, Checkbox }}` on
  `<PretableSurface>` and `<Pretable>` replaces the grid's seven chrome text
  fields and all seven of its checkboxes, the same way `Button`, `IconButton` and
  `Select` already do. The fields are the filter dialog's value and its two range
  bounds, the tool panel's three filter-row values, and the Columns search box;
  the checkboxes are row select, header select-all, the boolean cell, the column
  visibility toggle, "hide grouped columns", and the two enum checklists.

  **`PretableButtonSite` is now `PretableSite`, and `PretableBuiltInButtonSite` is
  `PretableBuiltInSite`.** The type names where any kit control sits, not where a
  button does, and a field and a checkbox have sites too. The union gains ten
  names: `filter-value`, `filter-row-value`, `tool-search`, `row-select`,
  `row-select-all`, `bool-cell`, `tool-column-toggle`, `hide-grouped`,
  `filter-choice` and `filter-row-choice`.

  **Three checkboxes are no longer `<input type="checkbox">`.** The filter
  dialog's enum checklist, the tool panel's filter-builder enum checklist and the
  "hide grouped columns" switch are now `button[role="checkbox"]` carrying
  `aria-checked`. A test keyed on `.checked`, on Playwright's `.check()` or on an
  `input[type=checkbox]` selector must read `aria-checked` and click the button
  instead; `toBeChecked()` still works, because it reads the ARIA state.

  **A listbox option is marked `data-pretable-option-value`, not `data-value`.**
  The select's open list is the one place where an attribute a consumer could
  already have written against `0.17.0` has been renamed: a selector like
  `[data-pretable-option][data-value="open"]` now matches nothing, and must read
  `data-pretable-option-value` instead. (This branch's own end-to-end suite broke
  on exactly that selector.) The new name says which option an element **is**, as
  against the select trigger's `data-pretable-value`, which is what that picker
  has committed.

  **Attributes.** Every kit field carries `data-pretable-text-input` and every kit
  checkbox `data-pretable-checkbox`, and each site keeps the `data-pretable-*`
  attribute it already had. The two enum checklists gain
  `data-pretable-filter-choice` and `data-pretable-filter-row-choice`, and each
  choice carries `data-pretable-option-value` too. The filter builder's checklist
  _wrapper_ is now `data-pretable-filter-row-set` — the field alongside it keeps
  `data-pretable-filter-row-value`, which the wrapper used to borrow.

  **Look.** The three ex-native checkboxes become the kit's 16px square drawn from
  the `--pretable-checkbox-*` tokens, in place of the browser's ~13px default. The
  Columns search box and every kit checkbox now take the product focus ring
  instead of the user agent's — visibly on the header select-all and the column
  visibility toggle, and on row select and the boolean cell too, though both are
  `tabIndex={-1}` and so out of a `Tab`'s reach. Nothing else moves: the seven
  fields and the four checkboxes that were already buttons keep their boxes, their
  element type and their spacing exactly.

  **Behaviour.** A kit checkbox's keyboard is the native button's — Space and
  Enter both activate. A consumer `onClick` runs before the toggle and may
  `preventDefault()` to veto it, which is how a shift-click range select keeps its
  click without a second write. `checked` accepts `"mixed"` for the header
  select-all's partial selection; it renders the minus glyph and toggles to
  `true`.

## 0.17.0

### Patch Changes

- The kit's picker, and the four `<select>` elements in the grid rebuilt on it. ([#582](https://github.com/cacheplane/pretable/pull/582))

  `PretableSelect` is a `button[role="combobox"]` that opens a portalled listbox,
  with `PretableSelectProps`, `PretableSelectOption` and `PretableSelectComponent`
  alongside it and a `Select` slot on `PretableComponents` —
  `components={{ Select }}` on `<PretableSurface>` and `<Pretable>` replaces every
  picker in the grid, the same way `Button` and `IconButton` already do.
  `PretableBuiltInButtonSite` gains four names: `filter-operator`,
  `filter-row-column`, `filter-row-operator` and `aggregate`.

  **The four pickers are no longer `<select>` elements.** The filter dialog's
  operator, the tool panel's filter column and filter operator, and the grouping
  aggregate picker are now `button[role="combobox"]` triggers carrying
  `data-pretable-value`, which open a `[data-pretable-listbox]` of
  `[data-pretable-option][data-value]` in `document.body`. A test keyed on
  `select`, on `.value`, on Playwright's `selectOption()` or on `toHaveValue()`
  must read the attribute and click the option instead. Every site keeps the
  `data-pretable-*` attribute it already had, and the aggregate picker gains
  `data-pretable-aggregate`.

  **Keyboard.** Arrows, Enter and Space open a closed picker; arrows wrap and skip
  disabled options; Home and End jump to the ends; typing a prefix jumps to the
  first match (the buffer clears after 500ms); Enter or Space commits; Escape
  closes back to the trigger; Tab closes and moves on. `onChange` fires only when
  the value actually changes. The trigger is an explicit tab stop in every
  browser, which the native control was not in WebKit.

  A disabled option is shown, skipped and inert rather than hidden — that is the
  aggregate picker's `Custom` entry, a consumer-written aggregator the grid
  displays but never writes back.

  **Styling.** The enum cell editor's list is now the kit list, so
  `data-pretable-enum-listbox` and `data-pretable-enum-option` are gone, replaced
  by `data-pretable-listbox` and `data-pretable-option` — plus `[data-active]` for
  the roving highlight and `[aria-selected="true"]` for the current value. Tokens
  are unchanged.

  **Layout.** The tool panel's filter rows wrap less: a picker now sizes to its
  own label, with an ellipsis, instead of to its longest option.

## 0.16.0

### Patch Changes

- The first two components of a kit the grid renders its own chrome from, and a ([#580](https://github.com/cacheplane/pretable/pull/580))
  `components` prop to replace either with your own.

  `PretableButton` (two looks: `ghost`, the 24px action with a hover tint, and
  `link`, plain accent text) and `PretableIconButton` (an icon-only button whose
  `aria-label` is a required prop — omitting the accessible name is now a
  compile error, and an empty one warns in development). Both are always
  `type="button"`, pass `className` and `style` straight through, forward their
  `ref`, and carry `data-pretable-button` / `data-pretable-icon-button`,
  `data-pretable-variant` (labelled buttons) and `data-pretable-site` for styling
  through the grid's usual attributes-and-tokens channel.

  `components={{ Button, IconButton }}` on `<PretableSurface>` and `<Pretable>`
  replaces a component everywhere it appears — the tool panel, the header, the
  group panel and the portalled filter dialog — and the replacement receives
  exactly the props the built-in does, `site` included, so it can branch on where
  in the grid it is. It must forward its `ref` (under React 18, `forwardRef`; under
  React 19 a plain `ref` prop): the grid anchors menus on and returns focus to
  that node.

  The grid's twelve plain push-buttons now render from these. Each keeps its
  original attribute (`data-pretable-filter-clear`, `data-pretable-tool-reset`,
  …), so selectors and stylesheets keyed on them keep working; the shared look
  moved from twelve site rules onto the component rules, and every site's
  computed box, colours and focus ring were measured before and after — no pixel
  moved. Three things did change on purpose: `Clear` and `Reset columns`, and the
  funnel, column-menu and chip-remove icon buttons, now wear the product's focus
  ring rather than the browser's; `Clear` and `Reset columns` carry the control
  radius (visible only on that ring's corners); and the kit icon-button rule does
  not set `position: relative` — the three grid buttons that enlarge their hit
  area with a `::after` declare it themselves, so a consumer rendering an
  absolutely-positioned child inside `PretableIconButton` should position the
  button explicitly.

  Two smaller notes. The set of built-in `site` names (`PretableBuiltInButtonSite`)
  grows additively — a new grid button may add one without a major bump. And the
  two portalled surfaces that host these controls, the filter dialog and the
  column menu, now declare `line-height` alongside the family, size and colour
  they already declared: `font: inherit` on a kit button had been pulling the
  host page's line-height into `Clear` and every menu item for a consumer with no
  CSS reset.

## 0.15.3

### Patch Changes

- The grid now answers two platform accessibility settings it was ignoring, and ([#578](https://github.com/cacheplane/pretable/pull/578))
  every theme declares its `color-scheme`.

  **Forced colours (Windows High Contrast).** A range selection was invisible.
  The fill is a translucent `background-image`, and forced colours drop the image
  and force the colour underneath to `Canvas` — so eleven selected cells came out
  identical to no selection at all, with only the single focused cell marked, and
  what the grid was about to copy could not be read off the screen. Selected cells
  now take `Highlight`/`HighlightText`, the pair the platform guarantees against
  each other, with `forced-color-adjust: none` so Chromium's text backplate does
  not paint an opaque rectangle over every word (it did; the computed styles were
  identical either way and only a screenshot told them apart). Descendants inherit
  the cell's colour, so a red P&L inside a selection cannot paint itself onto the
  fill at whatever contrast it happened to have. Disabled menu items take
  `GrayText`. The rest of the grid needed nothing: the border cage carries the
  structure, the row-select glyph is drawn in `currentColor`, and the frozen edge
  falls back to the pinned cell's own border.

  **Reduced motion.** `grid.css` animated three things and offered no way out; a
  consumer cannot patch that without re-implementing rules they do not own. All
  three are decoration and are now switched off under
  `prefers-reduced-motion: reduce`, with a guard that fails if a future animation
  is not named there too.

  **`color-scheme`.** Only `pretable.css` declared it, so an Excel- or
  Material-themed grid kept light scrollbars and a light `<select>` popup inside a
  dark app — the one part of the surface a theme cannot reach with a custom
  property. Both now declare it, Material in each mode it ships.

## 0.15.2

### Patch Changes

- The grid's list-shaped menus — the tool panel's column kebab (pin placement + ([#573](https://github.com/cacheplane/pretable/pull/573))
  auto width), the `+ Add group` menu and the header's `⋮` — now size to their
  own labels, dim the item that is already the current state, and rule off the
  mode bit from the commands.

  All three shared `popoverStyle`, which stamps a fixed 240px width: the right
  call for `FilterMenu`, a dialog whose form controls stretch to their container,
  and wrong for a menu of four short labels, which was drawn as a mostly empty
  rectangle spilling well past the grid. Menus now take `menuPopoverStyle` —
  content width between a 160px floor and the dialog's 240px, still clamped
  horizontally against 240 so the right edge stays safe without measuring.

  The pin menu disables the placement the column is already in, but
  `[data-pretable-menu-item]` had no disabled treatment at all: the disabled item
  kept the enabled color, the pointer cursor, and the hover highlight, so the one
  item that cannot be chosen read as the obvious one to click. It now takes the
  tool pane's standard disabled treatment (`--pretable-text-dim`, default
  cursor), and the hover rule skips it.

  `ColumnRowMenu` gained a `role="separator"` between the one-shot pin commands
  (which close the menu) and the auto-width checkbox (which stays open) —
  `[data-pretable-menu-separator]`, styled by `grid.css`, and not a focus stop.

  The same pass over the rest of the portaled surfaces, which cannot inherit
  anything from the grid:

  - The header's filter dialog declared `font: inherit`, a shorthand that pulls
    the HOST PAGE's size and line-height in — so it drew at the consumer's body
    font (16px on our own site) while every other popover sat at
    `--pretable-font-size-cell`. It now declares the whole trio, as the enum
    listbox and date popover already did, and `[data-pretable-column-menu]`
    gained the `color` it was missing.
  - The dialog's operator `<select>` and value `<input>` were 28px and 33px in a
    stacked pair, because Chrome forces `line-height: normal` on a select and
    ignores what it is given. Both now take one explicit `block-size`, the way
    the tool pane's identical controls already do.
  - Those fields kept the UA focus ring, which takes the CONSUMER's
    `accent-color` — a different colour, width and offset from the ring on the
    same controls in the tool pane. They now take `--pretable-focus-ring`.
  - The column-reorder ghost is a copy of a header cell but declared neither
    size nor weight and took the cell colour, so the label under the cursor was
    bigger and lighter than the column it came from. It now mirrors the header.
  - The date editor's month steppers disable at the calendar's min/max month
    with no disabled treatment and a live hover accent — the menu items' defect
    in a second place. Fixed the same way.

  `grid.css`'s "portaled popovers declare the sans font themselves" guard is why
  only half of this was caught: it checked `font-family` alone. It now checks
  size and colour too, rejects the `font: inherit` shorthand, and is joined by
  guards for the ghost's header type, the disabled treatment, the hover
  guards, and the dialog's focus ring — each mutation-tested to fail.

- The frozen-column seam now runs through the header row instead of starting ([#575](https://github.com/cacheplane/pretable/pull/575))
  below it.

  `--pretable-seam-color` was drawn by `[data-pretable-cell][data-pretable-pinned]`
  only. The pinned HEADER cells took the opaque `--pretable-bg-header` fill and
  nothing else, so the shadow that marks the frozen edge stopped dead at the
  header — a header-tall gap at the top of a boundary that is meant to run the
  height of the grid, visible on any grid with a pinned column and a horizontal
  scroll. The header's pinned rule is now split per side, each carrying the
  mirrored offset its body counterpart has.

  The guard that should have caught this named `[data-pretable-cell]` alone; it
  now covers the header rules too, on both sides, and checks that the seam did
  not cost the opaque fill.

- The frozen-column seam is now one continuous edge instead of a shadow that ([#577](https://github.com/cacheplane/pretable/pull/577))
  faded out at every row boundary.

  It was a `box-shadow` on each pinned CELL, and a per-cell shadow cannot tile.
  The blur has to stay inside the cell — a spread any less negative bleeds above
  and below it and doubles into a dark band at each boundary — so the seam faded
  to nothing once per row and read as a dashed edge rather than a frozen pane's.

  grid.css now draws it as one full-height gradient per plane: the sticky header
  row and the scroll content, meeting exactly at the header's lower edge. A
  gradient has no falloff along its own axis, so each box is uniform for its
  plane's whole height. The surface publishes where each edge falls
  (`--pretable-pinned-left-edge` / `--pretable-pinned-right-edge`, gated by
  `data-pretable-pinned-left` / `-right`), taking the right-hand one through the
  same `getPinnedRightEdge` the right-pinned cells use so the seam cannot land a
  pixel off the column it marks. `--pretable-seam-color` still colours it, and a
  side with nothing pinned draws nothing.

## 0.15.1

## 0.15.0

## 0.14.4

## 0.14.3

## 0.14.2

## 0.14.1

## 0.14.0

## 0.13.1

## 0.13.0

## 0.12.1

## 0.12.0

### Patch Changes

- Styles for the tool panel's pane-resize handle: a slim strip on the pane/grid seam (`data-pretable-pane-resize`) with a hover/focus tint over existing tokens, a `col-resize` cursor, and a 24px hit area on coarse pointers. ([#539](https://github.com/cacheplane/pretable/pull/539))

## 0.11.0

### Minor Changes

- Modernize the public package build architecture and support both React 18 and ([#537](https://github.com/cacheplane/pretable/pull/537))
  React 19. All public packages retain first-class ESM and CommonJS package-name
  imports, with an explicit ES2018 syntax and runtime API compatibility contract.
  Generated filenames and private `dist` paths are not stable or supported; use
  the documented package root and exported subpaths.

- Tool panel: a rail-and-pane shell on `PretableSurface`, on by default, opening ([#486](https://github.com/cacheplane/pretable/pull/486))
  with a columns section.

  The rail is a strip of section tabs docked at the grid's right edge, inside the
  card; selecting a tab opens a 264px pane between the body viewport and the
  rail. The rail borrows the header's surface and the pane the toolbar's, so the
  panel reads as chrome, not content. It ships enabled — `toolPanel={false}`
  removes it — and `PretableToolPanelConfig` drives the open section either way:
  `activeSection`/`onActiveSectionChange` controlled, `defaultActiveSection`
  uncontrolled. The `<Pretable>` preset passes the prop through, which retires
  its documented "no configuration UI" limitation.

  The columns section lists every column, subgrouped by pin state: a checkbox
  toggles visibility (the engine's new `hidden` flag and `setColumnVisible`,
  released alongside in `@pretable/core`, so width, pin state and relative order
  survive a round trip), a search box filters the list, "Reset columns" restores
  the mount-time configuration, and a per-row kebab menu offers the three pin
  placements. Rows reorder by dragging the grip or with Shift+ArrowUp/Down on it;
  Escape abandons an in-flight drag or keyboard move without touching the engine.

  In `@pretable/ui`, the card chrome — border, radius, shadow — moves up from the
  scroll viewport onto a layout wrapper that encloses viewport, pane and rail, so
  the docked panel sits inside the card rather than bolted onto it; the boxes
  inside surrender their own copies and meet at hairlines. A grid rendered
  without the panel paints identically to before.

- Tool panel: a filters section on the rail, building the query's AND/OR tree. ([#494](https://github.com/cacheplane/pretable/pull/494))

  `ToolPanelSectionId` widens to `"columns" | "filters"`, and the rail grows a
  second tab. The pane it opens is a filter builder over `query.filters` as the
  engine holds it — leaves, groups, and nesting — rather than the per-column view
  the header funnel offers:

  - A row per leaf: column, operator, and a value control typed off the column
    (`text`, `number`, `date`, a checklist for enums and booleans). The operator
    vocabulary is the funnel menu's, so the same filter reads identically in both
    places, and a column's `filterOperators` prunes both lists.
  - `+ filter` and `+ group` at every level; the join between siblings is one
    control per run, because a sibling list has exactly one connective.
  - Commits are live — discrete changes at once, a value the user is still typing
    after a short dwell — so there is no Apply button. A row whose operator has no
    operand yet holds its place as an empty group, which constrains nothing: an
    unfinished row never moves the grid.
  - Enum columns that declare no `options` load their choices through the
    surface's distinct-value path, and inherit its incomplete-universe warning
    under external filtering.
  - The section subscribes to the row model itself, so a filter committed
    elsewhere — a header funnel, a controlled `query` — is reflected in the panel
    as it lands.

  Every string the section renders is a message, resolved off the `messages`
  prop like the rest of the grid: `toolPanelFiltersLabel` for the tab,
  `toolPanelAddFilterLabel`/`toolPanelAddGroupLabel` for the add pair,
  `toolPanelFilterWhereLabel`/`toolPanelFilterJoinLabel` and the join's action
  sentence, the control labels, the remove button, and the nesting refusal.

  `@pretable/ui` ships the section's rules — the row grid, the run rail and its
  join control, the nested-group indent, and the refusal styling for a disabled
  add action.

- Tool panel: a grouping section on the rail — the third pane. ([#507](https://github.com/cacheplane/pretable/pull/507))

  `ToolPanelSectionId` widens to `"columns" | "filters" | "grouping"`, and the
  rail grows a third tab. The pane holds four blocks, top to bottom:

  - A **group-by list**: one row per grouping level, in level order — add a
    level from the `+ Add group` menu (any data column not already grouped),
    remove one with its ✕, reorder by dragging the grip or with
    `Shift+ArrowUp`/`Shift+ArrowDown` on it. The list is a pure projection of
    the query's `rowGroups` — the same model the drag-to-group strip writes, so
    the two surfaces never disagree.
  - **Expand all / Collapse all**, disabled while nothing is grouped.
  - A **Hide grouped columns** switch over the engine's `hideGroupedColumns`.
    A consumer who keeps driving the surface prop of the same name after mount
    retains ownership — the prop writes back and clobbers pane writes; one who
    leaves it alone after mount cedes the state to the pane.
  - A per-column **aggregate picker** (rows mode only — in explicit-model mode
    the block is absent, since the caller owns their row model and an override
    would change nothing a group row shows). Options are `Default (…)` — no
    override, showing what the column's prop declares — `None`, and the
    type-valid builtins (number columns: Sum/Average/Min/Max/Count; every other
    type: Count). `None` writes the new `null` override, meaning "show no
    aggregate"; `Default (…)` clears the override entirely, so "no override"
    and "overridden to the same value" never look alike.

  A grouped column also gains a quiet "grouped" marker in the filters section's
  column picker, shown only while the column is not drawn (grouped with
  hide-grouped on) — distinct from the "hidden" marker, which wins when both
  apply.

  Every string the section renders is a message: `toolPanelGroupingLabel` for
  the tab, the group-by labels (`toolPanelGroupByLabel`,
  `toolPanelAddRowGroupLabel`, `toolPanelRemoveGroupLabel`,
  `toolPanelReorderGroupLabel`, `toolPanelNoGroupsMessage`), the expansion pair,
  `toolPanelHideGroupedColumnsLabel`, the aggregate strings
  (`toolPanelAggregatesLabel`, `toolPanelAggregateColumnLabel`, the
  `Default`/`None`/`Custom` options, and the five builtin names), and
  `toolPanelColumnGroupedMarker` for the filters-picker marker.

  `@pretable/ui` ships the section's rules — the group-by rows and their grips,
  the expansion button pair, the switch row, and the aggregates block.

## 0.10.0

## 0.9.0

## 0.8.0

## 0.7.0

## 0.6.2

## 0.6.1

## 0.6.0

## 0.5.2

## 0.5.1

## 0.5.0

### Minor Changes

- Release the work merged since 0.4.0. Ten commits landed on `main` without changesets and so were never published; this releases them together. ([#330](https://github.com/cacheplane/pretable/pull/330))

  **Row model (#321)** — the incremental row-model migration completes, changing public surface in `@pretable/core` (grid construction, the local row model, and the exported types).

  **Cell presentations (#318, #319)** — the semantic ramp and the first cell presentations, then badge and entity presentations, added to `@pretable/react`'s public API.

  **Theming (#322)** — `pretable.css` is the house theme and the documented default; Excel and Material become compatibility skins.

  **Fixes (#324, #325)** — a focused cell now draws exactly one ring rather than two, which also restores the pinned-column seam the duplicate ring had been evicting from its `box-shadow` slot; the Material dark checkmark moves from 1.70:1 to 7.73:1 contrast; and the row-height floor follows `--pretable-row-height` instead of a hard-coded 44px, so a themed density change is honored by measured and estimated rows alike.

## 0.4.0

### Minor Changes

- Add `@pretable/ui/themes/pretable.css`, a first-party house theme. ([#308](https://github.com/cacheplane/pretable/pull/308))

  Excel and Material are imitations of other products. This one is the grid's own voice, and its
  identity is craft rather than hue: hairline rules, horizontal-only separation, a quiet header, honest
  elevation, and a single functional interaction colour that reads as a system convention rather than a
  brand.

  The reference designs get away with near-invisible hairlines because their tables sit on a grey page.
  pretable never paints the host's page, so it paints its own canvas _inside_ the component: the header
  rail and the drag-to-group strip are tinted 1.14:1 off the data surface, which is what lets the rules
  stay hairlines and gives them something to read against. Group rows sit half a step off that canvas,
  so they read as structure without flattening into the records they contain, and pinned columns stay
  the same white as the data — a frozen column is data, not chrome.

  Vertical rules are dropped entirely (`--pretable-rule-vertical: transparent`); the frozen-column edge
  is carried by `--pretable-seam-color` instead. That matters more as rows get taller, where a vertical
  divider becomes a long empty channel running through whitespace.

  Ships all 45 contract tokens at `:root` plus `--pretable-group-indent`, a `[data-theme="dark"]` block
  that restates every colour rather than aliasing, and three `[data-density]` tiers. Default density is
  standard: 48px rows under a 52px header.

  Existing themes are untouched. One change reaches beyond the new file: `--pretable-shadow-card` was
  declared by every theme and consumed by nothing, so the grid's container now actually applies it.
  That lets a theme separate the grid from the host page with elevation instead of a drawn frame —
  which the frame alone cannot do, because `--pretable-rule-strong` is also the sticky header's
  underline and owes 3:1 there. Excel and Material set it to `none` and are visually unchanged; a
  third-party theme that already declared a real value will now see it paint.

## 0.3.2

### Patch Changes

- Wire the frozen-column seam, and stop it notching group bands. ([#299](https://github.com/cacheplane/pretable/pull/299))

  `--pretable-shadow-seam` was declared by every theme and read by nothing. That left a latent hole:
  a theme that drops the vertical rule **and** gives `--pretable-bg-pinned` no tone step has no
  frozen-column boundary at all — and because unpinned cells scroll underneath pinned ones, text would
  appear clipped mid-glyph at an invisible line. Both shipped themes escape only because they mark
  that edge twice over, with a tone step and a vertical rule.

  It is renamed `--pretable-seam-color` and now holds a colour rather than a whole shadow. The right
  edge needs the mirror of the left edge's offset, and a single shadow value cannot be reversed, so
  `grid.css` owns the geometry — which is structural — and the theme owns the strength. Excel and
  Material set it to `transparent` and are visually unchanged.

  Also fixes a defect introduced when pinned cells and group rows got their own surface tokens: both
  pinned rules follow the group-row rule at equal specificity, so any theme that stops aliasing
  `--pretable-bg-pinned` and `--pretable-bg-group-row` together would see a frozen column punch a
  visible notch through every group band. The shipped themes were immune only by accident.

  Custom themes: rename `--pretable-shadow-seam` to `--pretable-seam-color` and give it a colour
  (`transparent` opts out).

## 0.3.1

### Patch Changes

- Replace the grid's glyphs with a first-party stroked icon set. ([#295](https://github.com/cacheplane/pretable/pull/295))

  There was no icon set — there were nine glyph sources across three incompatible rendering systems.
  Two _filled_ SVGs (the filter funnel and the column-menu overflow) authored on a 16 grid but drawn
  at 11px, so every edge landed on a fractional pixel. Six Unicode text characters — the sort arrows,
  the group twisty, the row-select tick, the indeterminate dash, the chip's close — which re-rendered
  in whatever font the active theme picked, so their weight, size and baseline shifted between Excel's
  Aptos Narrow and Material's Roboto and again across platforms. And a CSS `radial-gradient` for the
  chip's grip dots. Nothing could give them a shared stroke weight or optical size.

  They are now nine glyphs on one 16px grid: 1.5px stroke, rounded caps and joins, drawn in
  `currentColor` and sized from a new `--pretable-icon-size` token — 12px under Excel, 16px under
  Material. No icon-library dependency, and nothing added to the public API.

  The one exception is the number editor's stepper arrows, which stay as text. Converting them was
  tried and measured: the editor's height moved 3px, its stepper column widened 3.6px, and the stacked
  buttons overflowed their container by 9px. No smaller size rescues it either — holding that column's
  width needs roughly a 6.4px glyph, whose stroke scales below 1px. The column is dimensioned around
  an 8px text glyph and needs redesigning before an icon fits.

  If you set `--pretable-icon-size` in a custom theme you control every glyph at once. If you do not,
  they fall back to 16px — an SVG with a `viewBox` and no width has no useful intrinsic size, so the
  fallback is load-bearing rather than decorative.

## 0.3.0

## 0.2.0

## 0.1.1

### Patch Changes

- Give the grid a real surface and elevation vocabulary, and fix three bugs it exposes. ([#288](https://github.com/cacheplane/pretable/pull/288))

  Pinned body cells and group rows no longer borrow `--pretable-bg-header`; they have
  `--pretable-bg-pinned` and `--pretable-bg-group-row`. Small affordances no longer borrow the card's
  `--pretable-radius`; they have `--pretable-radius-control`, because a 12px card radius renders a
  14px button as a circle. And `--pretable-reorder-ghost-shadow` — four of whose five uses were
  popovers, not drag ghosts — is renamed `--pretable-shadow-overlay`, joined by
  `--pretable-shadow-card` and `--pretable-shadow-seam`.

  Every new token defaults to the value Excel and Material already resolved, so **neither theme
  changes appearance**, verified in a browser across light and dark. The exception is Material's small
  controls, which stop being circles.

  Three fixes. Row hover was declared before the pinned-cell rules and, since every selector in
  `grid.css` is `:where()`-flattened to specificity zero, lost to them — so hovering a row left its
  frozen columns unhighlighted and the row visibly broke in half at the pinned edge.

  Fixing that exposed a worse one. Hover and selection are translucent state layers, and both replaced
  the surface fill rather than tinting it. Pinned cells are `position: sticky` with unpinned columns
  scrolling underneath, so a hovered or selected pinned cell lost its opacity and let the scrolled-under
  column print straight through it — under Excel, whose hover is `transparent`, completely. Both now
  paint into the `background-image` layer and compose over whatever surface colour is beneath, which
  also means hover finally tints a zebra row instead of erasing its stripe.

  Third: Material's dark mode never overrode the shadow token, so every dark-mode menu, popover and
  listbox cast a black shadow onto a near-black surface and nothing read as lifted.

  If you have a custom theme, rename `--pretable-reorder-ghost-shadow` to `--pretable-shadow-overlay`
  and add `--pretable-bg-pinned`, `--pretable-bg-group-row`, `--pretable-radius-control`,
  `--pretable-shadow-card` and `--pretable-shadow-seam`. Aliasing the two surface tokens to
  `--pretable-bg-header` reproduces the old appearance exactly.

## 0.1.0

### Minor Changes

- Add server-authority primitives (experimental). ([#286](https://github.com/cacheplane/pretable/pull/286))

  An upstream processor — a server, a worker, a wasm index — can now own
  filtering and sorting while Pretable renders honest counts and an honest data
  lifecycle.

  - `processing: { filter, sort }` on `createGrid` / `PretableSurface` selects
    per-operation processing authority. `"external"` displays the state (funnel
    indicators, header arrows, `snapshot.filters`, `snapshot.sort`) without
    applying it to the loaded records.
  - `setRows(rows, meta)` and `setResultMeta(meta)` accept a `PretableResultMeta`
    of `{ total, datasetKey }`. `snapshot.matchingTotal` reports the matching
    population; a changed `datasetKey` clears selection, focus, group expansion
    and any in-flight edit.
  - `dataState` (no default) turns on lifecycle presentation: loading / empty /
    error body blocks, a `data-pretable-data-phase` styling hook, and result and
    error announcements. `renderBodyState` overrides the built-in blocks.
  - `aria-rowcount` publishes the exact population under full external authority
    with an exact total and no grouping, and downgrades honestly otherwise.
    `aria-busy` is never set on the grid.
  - Select-all, copy, group child counts and `formatAggregate` are scoped
    `"all" | "loaded"` so a partial window can never be described as everything.
  - `column.filterOperators` prunes the funnel menu to operators the processor
    can honor.

  **Breaking:** `PretableGridSnapshot.totalRowCount` and
  `PretableTelemetry.totalRowCount` are renamed to `loadedRowCount`. There is no
  alias — the old name became wrong the moment two totals existed.

  **Also breaking:** four of the new members are required, not optional, so any
  hand-built object of these types stops compiling until it supplies them —
  `matchingTotal` and `datasetKey` on `PretableGridSnapshot`, `matchingTotal` on
  `PretableTelemetry`, and `scope` on `PretableAggregateFormatInput`. Code that
  only reads these types is unaffected.

## 0.0.14

## 0.0.13

### Patch Changes

- Split the grid's line vocabulary and give numeric columns real alignment. ([#269](https://github.com/cacheplane/pretable/pull/269))

  `--pretable-rule` previously coloured both the horizontal row hairline and the
  vertical column divider, so no theme could drop the vertical gridlines without
  also losing row separation. Two new tokens, `--pretable-rule-vertical` and
  `--pretable-rule-width`, split the axes. Both shipped themes alias the vertical
  token back to `--pretable-rule`, so Excel and Material render unchanged.

  Columns now carry an optional `align` (`"start" | "center" | "end"`), and the
  surface emits `data-pretable-column-type` and `data-pretable-column-align`.
  Number columns default to trailing alignment with tabular, lining figures — in
  the grid's own font, not a monospace substitute. Alignment uses
  `justify-content: safe flex-end`; the `safe` keyword matters, because a plain
  trailing alignment clips an over-wide value at its leading edge, which would
  render `1,234,567` as a legible and completely wrong `34,567`.

  Fixes a bug where header cells, which render as `<button>`, never reset the
  user-agent button background — so the grid only looked correct in apps that
  happen to ship a CSS reset.

  Removes three declarations that never painted: the `[data-pretable-numeric]`
  rule, which nothing has ever emitted despite `@pretable/ui`'s README advertising
  it as part of the public attribute contract; the `[data-pretable-toolbar]` and
  `[data-pretable-status-bar]` rules, which no component can emit; and the
  selection rule's `background`, which could never win against the `aria-selected`
  rule that follows it at equal specificity. The selection rule keeps its `color`,
  which is load-bearing.

## 0.0.12

## 0.0.11

## 0.0.10

## 0.0.9

### Patch Changes

- Fix row grouping selection, focus, clipboard output, and treegrid accessibility, ([#259](https://github.com/cacheplane/pretable/pull/259))
  including keyboard grouping controls and expansion announcements.

## 0.0.8

## 0.0.7

### Patch Changes

- Render grouped rows with a derived group column, aggregate formatting, and the ([#255](https://github.com/cacheplane/pretable/pull/255))
  ARIA treegrid keyboard model. Grouped grids now expose expandable hierarchy
  rows with themed indentation and keep focus anchored when groups collapse.

- Let header dividers inherit `--pretable-rule` from the grid skin instead of a ([#252](https://github.com/cacheplane/pretable/pull/252))
  fixed inline color, so they match body gridlines in light and dark themes and
  respond to consumer token overrides.

## 0.0.3

### Patch Changes

- Fix autosize after an empty first render, header layout, and cell clipping. ([#211](https://github.com/cacheplane/pretable/pull/211))
  - `setRows` now re-runs autosize against the incoming rows. Fetch-then-render is
    the usual order, so the first pass sees no rows and autosize can only fall
    back to its minimum width — which it then kept for the rest of the grid's
    life. Measured from the original column definitions, since autosize skips any
    column that already carries a width; widths the consumer set are left alone.
  - The header cell's inline style was `display: grid` with `align-items: start`.
    Inline styles beat the skin no matter how it is layered, so this quietly
    overrode `[data-pretable-header-cell]`'s `display: flex; align-items: center`
    in `@pretable/ui`, and stacked any multi-node `renderHeaderCell` into rows
    that overflow the header strip. Now flex/center, matching the skin.
  - The default header rendered the words "Newest", "Oldest", and "Sort" — date
    vocabulary applied to every column, which reads wrong on a name or a number.
    Sorted columns now show a direction glyph (`▲`/`▼`) carrying
    `data-pretable-sort-indicator` for themes to target; unsorted columns show
    none, with `aria-sort` and the button's `aria-label` carrying the state.
    **Consumers asserting on that text will need to update**; `renderHeaderCell`
    still overrides the default entirely.
  - Body cells now set `overflow: hidden`. Cells are absolutely positioned, so a
    value wider than its column used to paint straight over its neighbour. Note
    that a cell is a flex container, where `text-overflow: ellipsis` has no
    effect — for an ellipsis, render the value inside a shrinkable element
    (`min-width: 0`) via the column's `render`.

## 0.0.2

### Patch Changes

- Add MIT license metadata, repository links, homepage links, and issue tracker ([#104](https://github.com/cacheplane/pretable/pull/104))
  metadata to the public packages as part of the open-source community health
  pass.
