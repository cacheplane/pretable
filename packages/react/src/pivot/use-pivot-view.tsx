import {
  cloneElement,
  createElement,
  Fragment,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type HTMLAttributes,
} from "react";
import { asSurfaceNodes } from "../filter-tree";
import type { PretableLocale } from "../locale";
import type { PretableToolPanelConfig } from "../pretable-surface";
import {
  resolveToolPanelRoster,
  type ToolPanelSectionDescriptor,
} from "../tool-panel";
import { defaults, filterLabel, type PretablePivotOptions } from "./messages";
import { Modal } from "./modal";
import { Report } from "./report";
import { usePivot, type Pivot } from "./runtime";
import { PivotIcon, Settings } from "./settings";

interface Args {
  options: PretablePivotOptions | undefined;
  source: Parameters<typeof usePivot>[0];
  complete: boolean;
  panel: boolean;
  roster: PretableToolPanelConfig["sections"];
  builtins: readonly ToolPanelSectionDescriptor[];
  active: string | null;
  select: (section: string | null) => void;
  width: number | null;
  paneWidth: number | null;
  viewportHeight: number;
  label: (id: string) => string;
  numberFormats: ReadonlyMap<string, Intl.NumberFormat>;
  columns: readonly { id: string; type?: string }[];
  schema: readonly { id: string; type?: string }[];
  filters: readonly unknown[];
  locale: PretableLocale | undefined;
  beforeEnter: () => void | false;
}

export function usePivotView({
  options,
  source,
  complete,
  panel,
  roster,
  builtins,
  active,
  select,
  width,
  paneWidth,
  viewportHeight,
  label,
  numberFormats,
  columns,
  schema,
  filters,
  locale,
  beforeEnter,
}: Args) {
  const settings = panel && (!roster || roster.includes("pivot"));
  const pivot = usePivot(
    source,
    options?.scope,
    options?.config,
    complete && (settings || !!options?.config),
    settings,
    schema,
  );
  const visible = !!pivot.active && pivot.eligible;
  const m = options?.messages
    ? {
        ...defaults,
        ...options.messages,
        countRecords:
          options.messages.countRecords ??
          options.messages.count ??
          defaults.countRecords,
      }
    : defaults;
  const prior = useRef<string | null>(null);
  const wrapper = useRef<HTMLDivElement>(null);

  const overlay =
    visible &&
    settings &&
    active === "pivot" &&
    width !== null &&
    width - (paneWidth ?? 264) - 36 < 320;
  // Closing inspection at a newly cramped width must leave focus in the
  // report. Keep the drawer deferred even if a controlled host delays closing.
  const [deferred, setDeferred] = useState(false);
  if (deferred && !overlay) setDeferred(false);
  const drawer = overlay && !deferred;
  function selectSection(section: string | null) {
    setDeferred(false);
    select(section);
  }
  const restoreRail = useRef(false);
  function dismiss() {
    restoreRail.current = true;
    select(null);
  }
  useLayoutEffect(() => {
    // The native modal keeps its siblings inert until it unmounts.
    if (!restoreRail.current || drawer) return;
    restoreRail.current = false;
    wrapper.current
      ?.closest("[data-pretable-tool-layout]")
      ?.querySelector<HTMLElement>(
        '[data-pretable-tool-tab][data-pretable-section="pivot"]',
      )
      ?.focus();
  });
  const { typed } = m;
  const fieldLabel = useMemo(() => {
    if (!visible || !pivot.authority) return label;
    const ids = new Set([
      ...pivot.authority.pivotFields,
      ...pivot.authority.detailFields,
    ]);
    const names = new Map<string, string>();
    const reserved = new Set<string>();
    const duplicates = new Set<string>();
    for (const id of ids) {
      const name = label(id);
      if (reserved.has(name)) duplicates.add(name);
      reserved.add(name);
      names.set(id, name);
    }
    // A generated label may itself be a literal header. Reserve all raw
    // names first, then each generated name, including localized collisions.
    for (const [id, name] of names) {
      if (!duplicates.has(name)) continue;
      const base = typed(name, id);
      let unique = base;
      let suffix = 2;
      while (reserved.has(unique)) unique = base + " #" + suffix++;
      reserved.add(unique);
      names.set(id, unique);
    }
    return (id: string) => names.get(id) ?? label(id);
  }, [visible, pivot.authority, label, typed]);
  const fields = useMemo(() => {
    if (!visible) return [];
    const axes = new Set(pivot.authority?.pivotFields);
    return columns
      .filter((c) => axes.has(c.id))
      .map((c) => ({
        id: c.id,
        label: fieldLabel(c.id),
        numeric: c.type === "number",
      }));
  }, [columns, fieldLabel, pivot.authority, visible]);
  const numeric = useMemo(
    () =>
      new Set(
        visible
          ? columns.filter((c) => c.type === "number").map((c) => c.id)
          : [],
      ),
    [columns, visible],
  );
  const content =
    visible && settings ? (
      <Settings
        m={m}
        fields={fields}
        pivot={pivot}
        dismiss={dismiss}
        drawer={drawer}
      />
    ) : null;
  const tableSections = useMemo(
    () =>
      resolveToolPanelRoster(
        roster?.includes("pivot")
          ? roster.filter((item) => item !== "pivot")
          : roster,
        builtins,
      ),
    [builtins, roster],
  );
  const descriptor: ToolPanelSectionDescriptor | undefined = content
    ? {
        id: "pivot",
        label: pivot.dirty ? m.settings + ", " + m.pending : m.settings,
        icon: PivotIcon,
        pending: pivot.dirty,
        render: () => content,
      }
    : undefined;
  const sections = descriptor
    ? resolveToolPanelRoster(roster, [...builtins, descriptor])
    : tableSections;
  const filter = visible
    ? filterLabel(m, fieldLabel, asSurfaceNodes(filters))
    : "";
  const applyPending = useRef(false);
  useLayoutEffect(() => {
    if (
      applyPending.current &&
      !pivot.pending &&
      drawer &&
      !pivot.failure &&
      !pivot.dirty
    )
      dismiss();
    applyPending.current = pivot.pending === "apply";
  });
  function area(
    table: ReactElement<HTMLAttributes<HTMLDivElement>>,
    liveRegion: ReactElement | null,
    disabledReason?: string,
  ) {
    return (
      <>
        {pivot.eligible && (
          <div ref={wrapper} data-pretable-pivot="toolbar">
            <div className="pt-pivot-buttons">
              <button
                type="button"
                aria-pressed={!visible}
                onClick={() => {
                  if (visible) {
                    pivot.exit();
                    select(prior.current);
                  }
                }}
              >
                {m.table}
              </button>
              <button
                type="button"
                aria-pressed={visible}
                disabled={!!disabledReason}
                aria-description={disabledReason}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  if (!visible) {
                    prior.current = active;
                    if (beforeEnter() === false) return;
                    pivot.enter();
                  }
                  if (settings) selectSection("pivot");
                }}
              >
                <PivotIcon />
                {m.pivot}
              </button>
            </div>
            {disabledReason && <span>{disabledReason}</span>}
            {visible && (
              <span title={filter}>
                {m.filters} · {filter}
              </span>
            )}
          </div>
        )}
        {visible
          ? cloneElement(table, {
              "aria-hidden": true,
              hidden: true,
              style: { ...table.props.style, display: "none" },
            })
          : table}
        {visible && (
          <div style={{ height: viewportHeight }}>
            <Report
              liveRegion={liveRegion}
              drawer={
                drawer ? (
                  <Modal name={m.settings} dismiss={dismiss} drawer>
                    {content}
                    {liveRegion}
                  </Modal>
                ) : null
              }
              onInspectionClose={() => {
                if (drawer) {
                  setDeferred(true);
                  select(null);
                }
              }}
              pivot={pivot}
              m={m}
              label={fieldLabel}
              numberFormats={numberFormats}
              numeric={numeric}
              filter={filter}
              locale={locale}
              openSettings={settings ? () => selectSection("pivot") : undefined}
              openFilters={
                panel && sections.some((s) => s.id === "filters")
                  ? () => select("filters")
                  : undefined
              }
            />
          </div>
        )}
      </>
    );
  }
  const applied: Pick<
    Pivot,
    "pending" | "report" | "authority" | "getSnapshot" | "dirty"
  > = pivot;
  return {
    area,
    sections,
    visible,
    overlay,
    selectSection,
    drawer,
    pivot: applied,
  };
}
