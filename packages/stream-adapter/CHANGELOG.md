# @pretable/stream-adapter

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

- Write the product name as "pretable" in error messages, type comments and package READMEs. ([#726](https://github.com/cacheplane/pretable/pull/726))

## 0.38.0

No changes in this release.

## 0.37.2

No changes in this release.

## 0.37.1

### Patch Changes

- `createBatcher` now merges calls for the same row within a frame, so adding a row and patching or removing it before the next frame no longer throws or stops the batcher. It finds row IDs with the row model's own `getRowId`, which local row models now publish; a custom model can provide one or pass it as an option. A frame that needs several transactions is not atomic. ([#716](https://github.com/cacheplane/pretable/pull/716))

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

No changes in this release.

## 0.31.0

No changes in this release.

## 0.30.0

No changes in this release.

## 0.29.0

No changes in this release.

## 0.28.0

No changes in this release.

## 0.27.0

No changes in this release.

## 0.26.0

No changes in this release.

## 0.25.0

No changes in this release.

## 0.24.3

No changes in this release.

## 0.24.2

No changes in this release.

## 0.24.1

No changes in this release.

## 0.24.0

No changes in this release.

## 0.23.0

No changes in this release.

## 0.22.0

No changes in this release.

## 0.21.0

No changes in this release.

## 0.20.3

### Patch Changes

- Update the JSON stream parser dependency to the 0.1 release line. ([#617](https://github.com/cacheplane/pretable/pull/617))

## 0.20.2

## 0.20.1

## 0.20.0

## 0.19.0

## 0.18.0

## 0.17.0

## 0.16.0

## 0.15.3

## 0.15.2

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

## 0.11.0

### Minor Changes

- Modernize the public package build architecture and support both React 18 and ([#537](https://github.com/cacheplane/pretable/pull/537))
  React 19. All public packages retain first-class ESM and CommonJS package-name
  imports, with an explicit ES2018 syntax and runtime API compatibility contract.
  Generated filenames and private `dist` paths are not stable or supported; use
  the documented package root and exported subpaths.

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

## 0.3.2

## 0.3.1

## 0.3.0

## 0.2.0

## 0.1.1

This version was assigned in the repository but was never published. The next
published `@pretable/stream-adapter` version was `0.2.0`.

## 0.0.14

## 0.0.13

## 0.0.12

## 0.0.11

## 0.0.10

## 0.0.9

## 0.0.8

## 0.0.7

## 0.0.5

### Patch Changes

- Consume `@cacheplane/json-stream` from npm instead of the workspace. ([#231](https://github.com/cacheplane/pretable/pull/231))

  The package carried the `@cacheplane` scope but lived in this repo. It now lives
  in `cacheplane/cacheplane` alongside `@cacheplane/partial-json` and
  `@cacheplane/partial-markdown`, with its history preserved, and is depended on
  here as `~0.0.4`.

  Nothing changes for consumers of `@pretable/stream-adapter`: the import
  specifier is identical and the exported surface never leaked json-stream's
  types. `~0.0.4` rather than `^0.0.4` is deliberate — carets do not range on
  `0.0.x` (`^0.0.4` resolves to exactly `0.0.4`), so a caret would require a
  pretable release to pick up every json-stream patch.

## 0.0.4

### Patch Changes

- Updated dependencies []:
  - @cacheplane/json-stream@0.0.4

## 0.0.3

### Patch Changes

- Realign to the `0.0.x` line shared by `@pretable/core`, `@pretable/react`,
  `@pretable/ui`, and `@cacheplane/json-stream`. No source changes — this
  release exists to bring the version numbers back into step.
- Updated dependencies []:
  - @cacheplane/json-stream@0.0.3

## 0.1.0

This version was published to npm in error and then withdrawn. It is no longer
installable, and npm permanently reserves the version so it cannot be reused.
`0.0.3` carries the same code.

### Minor Changes

- Promote stream-adapter from `@pretable-internal/` to the public ([`327d6c6`](https://github.com/cacheplane/pretable/commit/327d6c60471b7215bda8bc4607daad8737b0f298))
  `@pretable/` namespace. Same exports, same behavior. The package was
  previously private and unreachable from npm despite being referenced in
  the marketing copy and the AI-agent setup prompt at https://pretable.ai.

### Patch Changes

- Add MIT license metadata, repository links, homepage links, and issue tracker ([#104](https://github.com/cacheplane/pretable/pull/104))
  metadata to the public packages as part of the open-source community health
  pass.
- Updated dependencies [[`a63886d`](https://github.com/cacheplane/pretable/commit/a63886d2131150f810c5210e0e1861f3ac6f8d09)]:
  - @cacheplane/json-stream@0.0.2

## 0.0.1

### Patch Changes

- Updated dependencies [[`c1fb1d3`](https://github.com/cacheplane/pretable/commit/c1fb1d3266dad24153de60b92931147f14667d5a)]:
  - @cacheplane/json-stream@0.0.1
