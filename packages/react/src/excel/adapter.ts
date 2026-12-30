import {
  createElement,
  Fragment,
  useInsertionEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from "react";
import type { ExcelSurface, PretableExcelExport } from "./bridge";
import {
  createController,
  type ExcelController,
  type ExcelOptions,
  type ExcelState,
} from "./controller";

export interface ExcelDialogProps {
  readonly controller: ExcelController;
  readonly state: Exclude<ExcelState, { phase: "closed" }>;
  readonly savedLabel?: string;
  readonly dirty: boolean;
  readonly filtered: boolean;
  readonly locale: ExcelSurface["locale"];
  readonly viewport: ExcelSurface["viewport"];
}

export function createExcelAdapter(
  options: ExcelOptions,
  Dialog: ComponentType<ExcelDialogProps>,
  downloadRequested = "Download requested",
): PretableExcelExport {
  function Review({ surface: input }: { surface: unknown }) {
    // The surface checks the full shape with its own row type at the call
    // site. No row crosses this adapter separately from the matching model.
    const surface = input as ExcelSurface;
    const committed = useRef(surface);
    useInsertionEffect(() => {
      committed.current = surface;
    });
    const [controller] = useState(() =>
      createController(options, () => committed.current),
    );
    const { slot } = surface;
    useLayoutEffect(() => {
      if (!slot) return;
      const handle = slot.current;
      handle.session = controller;
      return () => {
        if (handle.session === controller) handle.session = undefined;
        controller.close();
      };
    }, [slot, controller]);
    useLayoutEffect(() => {
      // A resize can turn a docked pivot editor into a modal drawer.
      if (surface.modal && controller.getSnapshot().phase !== "closed")
        controller.close();
      else controller.refresh();
    });
    const state = useSyncExternalStore(
      controller.subscribe,
      controller.getSnapshot,
      controller.getSnapshot,
    );
    const dialog =
      state.phase === "closed" || surface.modal
        ? null
        : createElement(Dialog, {
            controller,
            state,
            savedLabel: surface.savedLabel,
            dirty: !!surface.dirty,
            locale: surface.locale,
            filtered:
              "layout" in state &&
              (surface.model.getState().snapshot.query.filters.length > 0 ||
                !!surface.model.getState().snapshot.query.quickFilterText),
            viewport: surface.viewport,
          });
    return createElement(
      Fragment,
      null,
      createElement(
        "span",
        { role: "status", className: "pt-sr-only" },
        state.phase === "closed" && state.requested ? downloadRequested : null,
      ),
      dialog,
    );
  }
  return { ɵReview: Review };
}
