/**
 * The English every user-facing string falls back to.
 *
 * Its own module, not a `const` beside {@link PretableSurfaceMessages}: the
 * surface file exports a component, and a second value export there trips
 * react-refresh's only-export-components rule — which is a real constraint,
 * not a lint quibble, since these defaults are imported by tests and by no
 * component.
 *
 * The interface stays where it is (it is public API, declared next to the
 * props that carry it); this is the ONE place a default lives. The tool
 * panel's sections take their strings as a resolved `messages` prop precisely
 * to keep that true — see `tool-panel/messages.ts`.
 *
 * Deliberately absent from `public_api.ts`: overriding is done through the
 * `messages` prop, and exporting the defaults would freeze this English as
 * API.
 *
 * The import is type-only and therefore erased — `pretable-surface` imports
 * this module at runtime, and a value import back would be a cycle.
 */
import type { PretableSurfaceMessages } from "./pretable-surface";

export const defaultMessages: Required<PretableSurfaceMessages> = {
  eligibilityLabel: ({ defaultLabel }) => defaultLabel,
  groupSelectionLabel: ({
    part,
    name,
    action,
    remove,
    checked = 0,
    matching = 0,
    collapsed = 0,
    total = 0,
  }) => {
    const verb = remove ? "Uncheck" : "Check";
    const status = () =>
      `${checked} checked · ${matching} matching` +
      (checked > matching ? ` · ${checked - matching} filtered out` : "") +
      (collapsed ? ` · ${collapsed} in closed groups` : "");
    switch (part) {
      case "all":
        return `${verb} all matching`;
      case "group":
        return `${verb} matching rows in ${name}`;
      case "leaf":
        return `${verb} row ${name}`;
      case "count":
        return `${checked} of ${total}`;
      case "description":
        return `${checked} of ${total} matching rows checked. Shift+Space to ${remove ? "uncheck" : "check"}.`;
      case "status":
        return status();
      case "settled":
        if (action === "add") return `Displayed rows checked. ${status()}.`;
        if (action === "replace") return `Checks replaced. ${status()}.`;
        return `${name}. ${status()}.`;
      case "progress":
        if (action === "add") return "Checking displayed rows…";
        if (action === "replace") return "Replacing checks…";
        return `${remove ? "Unchecking" : "Checking"} ${name ?? "all matching rows"}…`;
      case "busy":
        return "Wait for the table to be ready.";
      case "none":
        return "No matching rows.";
      case "clear":
        return "Clear checks";
      case "cancel":
        return "Cancel";
      case "cancelled":
        return "Checking cancelled. Checks unchanged.";
      case "empty":
        return "Check rows before exporting the selection.";
      case "omitted":
        return `${checked - matching} filtered out · ${collapsed} in closed groups. Clear filters and expand groups, or clear checks and select fewer rows. Try again.`;
      case "limit":
        return "Unable to update checks. Narrow the filter and try again.";
    }
  },
  rangeEditLabel: ({ part, column, count, rowId }) =>
    ({
      action: "Apply to selection",
      unavailable:
        "Select two or more cells in one editable column when the table is ready.",
      targets: `${count} ${column} cells`,
      mixed: "Mixed values",
      true: "True",
      false: "False",
      cancel: "Cancel",
      apply: "Apply",
      close: "Close",
      checking: "Checking selection…",
      hint: "One Undo restores the original values.",
      invalid: "Enter a valid value for every selected cell.",
      locked: `Row ${rowId} is locked. No cells changed.`,
      stale:
        "The selection or data changed. Close and try again. No cells changed.",
      limit: "Select a smaller range of up to 16 cells. No cells changed.",
      changed: `${count} ${count === 1 ? "cell" : "cells"} changed`,
      unchanged: "No cells changed",
    })[part],
  fillDownLabel: ({ part, column, count, matched, ordinal, row }) => {
    const cells = count === 1 ? "cell" : "cells";
    const destinations = `${count} ${count === 1 ? "destination" : "destinations"}`;
    return {
      action: "Fill Down",
      handleHint: "Drag down to fill",
      handleDescription:
        "Drag down to fill, or select a range and choose Fill Down.",
      handleCount: row ? `From ${row} · ${destinations}` : destinations,
      handleLimit: "Up to 15 destinations. Drag back to shorten.",
      handleWholeTable:
        "The range covers the entire table. Drag back to shorten.",
      handleInvalid: "Drag to a data row below the source.",
      handleCancelled: "Fill cancelled.",
      handleDeclined: "Select the range and choose Fill Down.",
      unavailable: "Select 2–16 cells in one editable column.",
      busy: "Finish editing and wait for the table to be ready.",
      source: "Source",
      sourceValue: "Source value",
      row: `Row ${ordinal}`,
      summary:
        `${column} · ${count} will change` +
        (matched
          ? ` · ${matched} already ${matched === 1 ? "matches" : "match"}`
          : ""),
      destinations,
      to: "to",
      empty: "Empty",
      matches: "Already matches",
      unchanged:
        count === 1
          ? "1 cell already matches."
          : `All ${count} cells already match.`,
      confirm: `Fill ${count} ${cells}`,
      checking: `Checking ${destinations}…`,
      blank: "The top cell is empty. Select a value to fill down.",
      invalid:
        "No cells were filled. Select a valid value for every destination.",
      locked: `${row} is locked. No cells were filled. All destinations must be editable, even those that already match.`,
      limit: "The values exceed the history limit. Select a smaller range.",
      stale:
        "The selection or report changed. No cells were filled. Select the cells again.",
      conflict:
        "The data changed. No cells were filled. Review the new values before continuing.",
      reviewAgain: "Review again",
      filled: `Filled ${count} ${column} ${cells}.${matched ? " " + matched + " already matched." : ""}`,
    }[part];
  },
  batchEditLabel: ({ part, count, formattedCount = String(count), value }) => {
    const changes = formattedCount + (count === 1 ? " change" : " changes");
    return {
      start: "Batch edit",
      done: "Done",
      review: "Review " + changes,
      close: "Close review",
      discard: "Discard",
      confirm: "Discard changes",
      keep: "Keep editing",
      question: "Discard " + changes + "?",
      save: "Save " + changes,
      saveAll:
        count === 1
          ? `Save ${formattedCount} hidden change`
          : "Save all " + changes,
      cancel: "Cancel",
      checking: "Checking " + changes + "…",
      publishing: "Saved, waiting for updated rows",
      heading: "Changes (" + formattedCount + ")",
      panel: "Review changes",
      hidden: formattedCount + " hidden",
      hint: "Filters and totals use saved values",
      saved: "Saved values",
      draft: "Draft. Saved value " + value,
      savedOnly: "Saved values only",
      output: "Saved values only for copy and export",
      before: "Saved",
      after: "Draft",
      intro: "Review edits before saving",
      copied: "Copied saved values",
      staged: changes + " staged",
      committed: "Saved " + changes,
      discarded: "Discarded " + changes,
      revert: "Revert",
      useCurrent: "Use current",
      reapply: "Review again",
      current: "Saved now · " + value,
      filtered: "Filtered out. Change filters to reveal this row.",
      column: "Hidden column. Show the column to reveal this change.",
      group: "In closed group. Expand the group to reveal this row.",
      absent: "Not set",
      empty: "Empty text",
      null: "Blank",
      true: "True",
      false: "False",
      invalid: "Enter a valid value.",
      locked: "This field is locked.",
      limit: "Batch limit reached. Revert a change or use a smaller value.",
      conflict: "This row changed elsewhere.",
      missing: "This row is no longer available.",
      cancelled: "Check cancelled.",
      stale: "The report changed. Check the changes again.",
      error: "Could not save. Check the changes and try again.",
      unavailable: "Finish other actions and wait for the table to be ready.",
      finish: "Save or discard batch changes first.",
      editing: "Batch editing",
      columnOrdinal: "Column " + formattedCount,
      entry: "Row " + formattedCount,
    }[part];
  },
  historyAction: ({ direction, next }) => {
    const verb = direction === "undo" ? "Undo" : "Redo";
    if (!next) return verb;
    if (next.batchCount)
      return (
        verb +
        " " +
        next.batchCount +
        (next.batchCount === 1 ? " change" : " changes")
      );
    return next.gesture === "edit"
      ? `${verb} edit`
      : `${verb} paste (${next.accepted} cell${next.accepted === 1 ? "" : "s"})`;
  },
  historyClearLabel: () => "Clear history",
  historyAnnouncement: (result) => {
    const { direction, gesture, accepted, rejected, clipped } = result;
    const action = direction === gesture ? gesture : `${direction} ${gesture}`;
    const skipped =
      (rejected ? `, ${rejected} rejected` : "") +
      (clipped ? `, ${clipped} clipped` : "");
    if (result.status === "refused") {
      const prefix = `Cannot ${action}.`;
      const diagnostics =
        direction === "paste" && skipped ? ` No cells saved${skipped}` : "";
      if (result.reason === "conflict")
        return `${prefix} One of the edited values changed.${diagnostics}`;
      if (result.reason === "limit")
        return `${prefix} The change exceeds the history limit.${diagnostics}`;
      if (result.reason === "stale")
        return `${prefix} The data changed. Try again.${diagnostics}`;
      if (result.reason === "cancelled")
        return `Change cancelled${diagnostics}`;
      return prefix + diagnostics;
    }
    if (result.status === "noop")
      return gesture === "paste" ? `No cells pasted${skipped}` : "No changes";
    if (result.batchCount)
      return (
        (direction === "undo"
          ? "Undid "
          : direction === "redo"
            ? "Redid "
            : "Saved ") +
        result.batchCount +
        (result.batchCount === 1 ? " change" : " changes")
      );
    const count = `${accepted} cell${accepted === 1 ? "" : "s"}`;
    if (direction === "paste") return `${count} pasted${skipped}`;
    if (direction === "edit") return "Edit saved";
    return `${direction === "undo" ? "Undid" : "Redid"} ${gesture}${gesture === "paste" ? ` of ${count}` : ""}`;
  },
  quickFilterLabel: ({ part, table }) =>
    ({
      label: "Quick filter",
      field: `Quick filter in ${table}`,
      placeholder: "Filter rows",
      clear: "Clear quick filter",
      retry: "Retry",
      columns: "Show columns",
      "pivot-disabled": "Clear Quick Filter to open Pivot",
      "find-disabled": "Wait for Quick Filter to finish before opening Find",
    })[part],
  quickFilterCount: ({ formattedCount, formattedTotal, total }) =>
    `${formattedCount} of ${formattedTotal} ${total === 1 ? "row" : "rows"}`,
  quickFilterState: ({ state }) =>
    ({
      pending: "Updating",
      previous: "Updating · showing previous results",
      error: "Quick filter couldn’t update",
      rejected: "Filter not applied",
      "no-columns": "No filterable columns",
      limit: "Use up to 512 characters and 32 distinct terms",
      empty: "No matching rows",
      "no-rows": "No rows",
      applied: "Showing previous results for",
      unfiltered: "Showing results without Quick Filter",
    })[state],
  findLabel: ({ part, table }) =>
    ({
      open: "Find",
      region: `Find in ${table}`,
      placeholder: "Find in table",
      clear: "Clear search",
      previous: "Previous match",
      next: "Next match",
      close: "Close Find",
    })[part],
  findState: ({ state }) =>
    ({
      searching: "Searching…",
      "no-columns": "No searchable columns",
      unavailable: "Find unavailable",
      empty: "No matches",
    })[state],
  findPosition: ({ formattedOrdinal, formattedTotal }) =>
    `${formattedOrdinal} of ${formattedTotal ?? "…"}`,
  findAnnouncement: ({ position, formattedRow, column, wrapped }) =>
    (wrapped ? `Wrapped to ${wrapped}. ` : "") +
    `${position}, ${column}, row ${formattedRow}`,
  selectionStatisticsLabel: ({ part }) =>
    ({
      region: "Selection statistics",
      metrics: "Selection metrics",
      selection: "Selection",
      sum: "Sum",
      average: "Average",
      min: "Min",
      max: "Max",
    })[part],
  selectionStatisticsCount: ({ unit, count, formatted }) =>
    `${formatted} ${count === 1 ? unit.slice(0, -1) : unit}`,
  selectionStatisticsState: ({ state }) =>
    ({
      idle: "Select cells to see statistics",
      pending: "Calculating…",
      unavailable: "Statistics unavailable",
      "multiple-columns": "Multiple columns",
      "no-numbers": "No numbers",
      overflow: "Outside numeric range",
    })[state],
  selectionStatisticsAnnouncement: ({
    selection,
    cells,
    numbers,
    reason,
    metrics,
  }) =>
    [
      selection,
      cells,
      numbers,
      reason,
      ...(metrics?.map(({ label, value }) => `${label} ${value}`) ?? []),
    ]
      .filter(Boolean)
      .join(", ") + ".",
  summaryCaption: ({ scope, loaded }) =>
    scope === "filtered"
      ? loaded
        ? "Matching loaded rows"
        : "Matching rows"
      : loaded
        ? "All loaded rows"
        : "All input rows",
  summaryServerLabel: () => "Server totals",
  summaryLoadedLabel: () => "Loaded rows only",
  summaryPartialLabel: () => "Partial result",
  summaryStaleLabel: ({ label }) => `Stale: ${label}`,
  summaryStateMessage: ({ state, message }) =>
    state === "loading"
      ? "Loading"
      : state === "error"
        ? message
          ? `Error: ${message}`
          : "Error"
        : "Unavailable",
  summaryMissingValue: () => "—",
  selectAllLabel: ({ scope }) =>
    scope === "loaded" ? "Select all loaded rows" : "Select all rows",
  selectAllAnnouncement: ({
    rowCount,
    columnCount,
    isAll,
    scope,
    loadedCount,
  }) =>
    isAll
      ? scope === "loaded"
        ? `${rowCount} of ${loadedCount} loaded rows selected`
        : "All rows selected"
      : `${rowCount} rows × ${columnCount} columns selected`,
  copyAnnouncement: ({ rowCount, columnCount, scope }) =>
    scope === "loaded"
      ? `${rowCount} loaded rows × ${columnCount} columns copied`
      : `${rowCount} rows × ${columnCount} columns copied`,
  copyFailedAnnouncement: () => "Copy failed",
  exportAnnouncement: ({ rowCount, columnCount, scope, complete }) => {
    const base =
      scope === "loaded"
        ? `${rowCount} loaded rows × ${columnCount} columns exported`
        : `${rowCount} rows × ${columnCount} columns exported`;
    // Said out loud, not left to the filename. The `-PARTIAL` marker travels
    // with the file on disk; it is not announced anywhere a screen-reader user
    // hears it, and this live region is the only place they learn the download
    // they just triggered is short.
    return complete ? base : `${base}, partial file`;
  },
  exportFailedAnnouncement: () => "Export failed",
  pasteAnnouncement: ({ cellCount, rejectedCount, clipped }) => {
    const base =
      cellCount === 0
        ? `No cells pasted, ${rejectedCount} rejected`
        : `${cellCount} cell${cellCount === 1 ? "" : "s"} pasted` +
          (rejectedCount > 0 ? `, ${rejectedCount} rejected` : "");
    return clipped.rows > 0 || clipped.columns > 0
      ? `${base}, clipped to fit`
      : base;
  },
  pasteFailedAnnouncement: () => "Paste failed",
  groupChildCountLabel: ({ childCount, scope }) =>
    scope === "loaded" ? `(${childCount} loaded)` : `(${childCount})`,
  emptyStateMessage: () => "No results",
  loadingStateMessage: () => "Loading…",
  dataErrorAnnouncement: ({ message }) =>
    message ? `Could not load results. ${message}` : "Could not load results",
  toolPanelLabel: () => "Tool panel",
  toolPanelColumnsLabel: () => "Columns",
  toolPanelFiltersLabel: () => "Filters",
  toolPanelResizeLabel: () => "Resize tool panel",
  toolPanelColumnGroupLabel: ({ pinned }) =>
    pinned === "left"
      ? "Pinned left"
      : pinned === "right"
        ? "Pinned right"
        : "Columns",
  toolPanelSearchColumnsLabel: () => "Search columns",
  toolPanelSearchColumnsPlaceholder: () => "Search",
  toolPanelNoColumnsMatchMessage: () => "No columns match",
  toolPanelResetColumnsLabel: () => "Reset columns",
  toolPanelReorderColumnLabel: ({ label }) => `Reorder ${label}`,
  toolPanelShowColumnLabel: ({ label }) => `Show ${label}`,
  toolPanelColumnMenuLabel: ({ label }) => `${label} column menu`,
  toolPanelPinLabel: ({ pinned }) =>
    pinned === "left" ? "Pin left" : pinned === "right" ? "Pin right" : "Unpin",
  toolPanelAutoWidthLabel: () => "Auto width",
  toolPanelAddFilterLabel: () => "+ filter",
  toolPanelAddGroupLabel: () => "+ group",
  toolPanelNoFiltersMessage: () =>
    "No filters. Every row in the grid is showing.",
  toolPanelFilterDepthRefusal: ({ maxDepth }) =>
    `The filter tree cannot nest deeper than ${maxDepth} levels.`,
  toolPanelNoFilterColumnsRefusal: () => "There are no columns to filter on.",
  toolPanelFilterColumnLabel: ({ hidden, groupedAway, groupedMarker }) =>
    hidden
      ? "Filter column, hidden"
      : groupedAway
        ? `Filter column, ${groupedMarker}`
        : "Filter column",
  toolPanelColumnGroupedMarker: () => "grouped",
  toolPanelFilterOperatorLabel: () => "Filter operator",
  toolPanelFilterValueLabel: () => "Filter value",
  toolPanelFilterMinimumLabel: () => "Filter minimum",
  toolPanelFilterMaximumLabel: () => "Filter maximum",
  toolPanelFilterValuesLabel: () => "Filter values",
  toolPanelNoFilterValuesMessage: () => "No values to choose from",
  toolPanelRemoveFilterLabel: ({ label }) => `Remove filter on ${label}`,
  toolPanelFilterWhereLabel: () => "Where",
  toolPanelFilterJoinLabel: ({ op }) => op,
  // The visible word first, then what a press does: `and` is the only text on
  // the control, so it IS the visible label and a name without it fails SC
  // 2.5.3 — see `JoinControl`'s TSDoc, which argues the whole sentence.
  toolPanelFilterJoinActionLabel: ({ opLabel, nextLabel }) =>
    `${opLabel}, join all conditions in this list with ${nextLabel}`,
  toolPanelGroupingLabel: () => "Grouping",
  toolPanelGroupByLabel: () => "Group by",
  toolPanelAddRowGroupLabel: () => "Add group",
  toolPanelRemoveGroupLabel: ({ label }) => `Remove grouping by ${label}`,
  // NOT the columns key's `Reorder ${label}`: the two grips coexist in one
  // panel, and identical accessible names would leave a screen-reader user
  // unable to tell reordering a column from reordering a grouping level.
  toolPanelReorderGroupLabel: ({ label }) => `Reorder grouping by ${label}`,
  toolPanelNoGroupsMessage: () => "No groups. Rows are ungrouped.",
  toolPanelExpandAllLabel: () => "Expand all",
  toolPanelCollapseAllLabel: () => "Collapse all",
  toolPanelHideGroupedColumnsLabel: () => "Hide grouped columns",
  toolPanelAggregatesLabel: () => "Aggregates",
  toolPanelAggregateColumnLabel: ({ label }) => `${label} aggregate`,
  toolPanelAggregateDefaultOption: ({ label }) => `Default (${label})`,
  toolPanelAggregateNoneOption: () => "None",
  toolPanelAggregateSumLabel: () => "Sum",
  toolPanelAggregateAvgLabel: () => "Average",
  toolPanelAggregateMinLabel: () => "Min",
  toolPanelAggregateMaxLabel: () => "Max",
  toolPanelAggregateCountLabel: () => "Count",
  toolPanelAggregateCustomLabel: () => "Custom",
};

type AvailabilityFormat = NonNullable<
  PretableSurfaceMessages["eligibilityLabel"]
>;
type CheckFormat = NonNullable<PretableSurfaceMessages["groupSelectionLabel"]>;

/** Keep the legacy label vocabulary intact. Hosts can override just the
 * unavailable count and have that wording follow the count into speech. */
export function eligibilityLabels(
  format: AvailabilityFormat,
  legacy: CheckFormat,
) {
  function label(
    part: Parameters<AvailabilityFormat>[0]["part"],
    defaultLabel: string,
    args: Omit<Parameters<AvailabilityFormat>[0], "part" | "defaultLabel"> = {},
  ) {
    return format({ ...args, part, defaultLabel });
  }
  const checks: CheckFormat = (input) => {
    const { part, ...args } = input;
    const {
      checked = 0,
      matching = 0,
      collapsed = 0,
      total = 0,
      eligible = 0,
      name,
      remove,
    } = args;
    const verb = remove ? "Uncheck" : "Check";
    if (part === "all") return label(part, verb + " all eligible", args);
    if (part === "group")
      return label(part, verb + " eligible rows in " + name, args);
    if (
      args.eligible === undefined ||
      !["count", "description", "settled", "status"].includes(part)
    )
      return legacy(input);
    const unavailable = total - eligible;
    const counts = { ...args, unavailable };
    const detail = unavailable
      ? label("unavailable", unavailable + " unavailable", counts)
      : "";
    const numerator = part === "status" ? matching : checked;
    const count = label("count", numerator + " of " + eligible + " eligible", {
      ...counts,
      checked: numerator,
    });
    const summary = detail ? count + " · " + detail : count;
    switch (part) {
      case "count":
        return summary;
      case "description":
        return label(
          part,
          summary +
            (eligible ? ". Shift+Space to " + verb.toLowerCase() + "." : ""),
          counts,
        );
      case "status":
        return label(
          part,
          checked +
            " checked · " +
            summary +
            (checked > matching
              ? " · " + (checked - matching) + " filtered out"
              : "") +
            (collapsed ? " · " + collapsed + " in closed groups" : ""),
          counts,
        );
      case "settled":
        return label(
          part,
          (input.collapsed === undefined &&
          legacy === defaultMessages.groupSelectionLabel
            ? name + ". " + checked + " checked."
            : legacy(input)) + (detail ? " " + detail + "." : ""),
          counts,
        );
      default:
        return legacy(input);
    }
  };
  return {
    checks,
    reason: () => label("reason", "Unavailable").trim() || "Unavailable",
    none: () => label("none", "No eligible rows."),
    error: () => label("error", "Couldn’t check availability"),
    retry: () => label("retry", "Retry"),
    removed: (removed: number) =>
      label(
        "removed",
        removed +
          (removed === 1 ? " check removed." : " checks removed.") +
          " No longer available.",
        { removed },
      ),
  };
}
