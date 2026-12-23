import type {
  PretableRemoteError,
  PretableRemoteNotificationStatus,
  PretableRemoteExportAdapter,
  PretableRemoteExportController,
  PretableRemoteNode,
  PretableRemoteQuery,
  PretableRemoteReadHandle,
  PretableRemoteSlot,
  PretableRemoteSignal,
  PretableRemoteStatus,
} from "./types";
import type { PretableRemoteSummaryAnswer } from "./summaries";
/** Accounted estimates, not a process heap cap. @public */
export interface PretableRemoteModelLimits {
  payloadEntries: number;
  payloadBytes: number;
  ingressBytes: number;
  responseBytes: number;
  stores: number;
  topology: number;
  depth: number;
  expansions: number;
  selectedIds: number;
  cellRanges: number;
  measurements: number;
  metadataBytes: number;
}
/** Value-free local refusal; provider failures remain a separate protocol. @public */
export type PretableRemoteCapacity =
  | "invalid-cost"
  | "stale-plan"
  | "unknown-scope"
  | "payload-capacity"
  | "metadata-capacity"
  | "minimum-visible-too-large"
  | "intent-capacity";
/** @public */
export interface PretableRemoteModelOptions {
  /** Subscribe after root admission. Changes never trigger an automatic refresh. */
  readonly notifications?: boolean;
  /** Request automatic verified transitions. Requires separate notification opt-in. */
  readonly liveValues?: boolean;
  /** Opt into one server-owned CSV job at a time, independent of viewport demand. */
  readonly exportAdapter?: PretableRemoteExportAdapter;
  readonly blockSize?: number;
  readonly limits?: Partial<PretableRemoteModelLimits>;
  /** Must be pure and finish within the 8 ms processing budget; this synchronous hook cannot be preempted. Reentrant/throwing hooks cause refusal. Transports must separately bound decoded bodies. */
  readonly estimateResponseBytes?: (value: unknown) => number;
  readonly now?: () => number;
}
/** Half-open display ranks. Demand is bounded to 64 aligned blocks. @public */
export interface PretableRemoteViewport {
  readonly start: number;
  readonly end: number;
  /** Prioritize the aligned block containing this keyboard target within the viewport. */
  readonly focusIndex?: number;
}
/** Loaded visible addresses only; groups and leaves remain distinct. @public */
export interface PretableRemoteLoadedEntry<TRow extends object> {
  readonly index: number;
  readonly node: PretableRemoteNode<TRow>;
}
/** Immutable consumer-owned view. Retaining old snapshots retains their data outside model budgets. @public */
export interface PretableRemoteModelSnapshot<TRow extends object> {
  readonly status: PretableRemoteStatus;
  readonly generation: number;
  /** Shared only by verified live successors of this accepted result. */
  readonly continuityId?: number;
  /** Generation of the visible root. Remains stable through a stale handover. */
  readonly acceptedGeneration?: number;
  /** Distinguishes root replacement from unrelated range capacity errors. */
  readonly refreshState?: "pending" | "available" | "unavailable";
  readonly rootCount: number;
  readonly displayCount: number;
  readonly residentCount: number;
  readonly residentLeafCount: number;
  readonly residentGroupCount: number;
  readonly capacity?: PretableRemoteCapacity;
  readonly error?: PretableRemoteError;
  readSlot(index: number): PretableRemoteSlot<TRow> | undefined;
  /** Changes on expansion and collapse, including same-sized branch swaps. */
  readonly projectionRevision?: number;
  /** Zero-based immediate sibling and aligned range coordinates for accessibility. */
  getRowPosition?(index: number):
    | {
        readonly ordinal: number;
        readonly siblingCount: number;
        readonly rangeStart: number;
      }
    | undefined;
  /** Stable group IDs, nearest parent first, for one-shot refresh anchoring. */
  getAncestorIds?(index: number): readonly string[];
  loadedEntries(): Iterable<PretableRemoteLoadedEntry<TRow>>;
  /** First aggregate for this column in the accepted (possibly stale) query. */
  getAggregateId?(columnId: string): string | undefined;
  getSummary(scope: "filtered" | "all"): PretableRemoteSummaryAnswer;
}
/** A privately staged frame. All methods must be synchronous.
 * @public */
export interface PretableRemotePreparedFrame {
  /** Recheck local navigation and geometry before commit. */
  ready(): boolean;
  /** Install the prepared frame before notifying observers. */
  commit(): void;
  /** Drop the frame and its reservations without changing the display. */
  cancel(): void;
}
/** Presentation participant for a single attached view. @public */
export interface PretableRemoteViewHooks<TRow extends object> {
  prepare(
    candidate: PretableRemoteModelSnapshot<TRow>,
    signal: PretableRemoteSignal,
  ): Promise<PretableRemotePreparedFrame>;
  /** Keep retirement credit until presented() or detach when revoke() cannot
   * synchronously release all references to the concealed frame. */
  readonly deferRevocationRelease?: boolean;
  /** Immediately remove protected content from display and interaction.
   * Unless release is deferred, also drop all references to the retired frame. */
  revoke(generation: number): void;
}
/** Independent demand on a shared result. Dispose on detach. @public */
export interface PretableRemoteView {
  /** Local viewport refusal. Observe with the model subscription. */
  readonly capacity: PretableRemoteCapacity | undefined;
  demandViewport(viewport: PretableRemoteViewport): Promise<void>;
  retry(): Promise<void>;
  /** Continuing live demand, independent of one-shot summary reads. */
  setSummaryScopes(scopes: readonly ("filtered" | "all")[]): void;
  /** Acknowledge display only after all references to the old frame are released. */
  presented(generation: number): void;
  dispose(): void;
}
/** A single grid's share of the model's retention limits. Reserve before allocating.
 * Refusal leaves published state intact and does not trigger a model notification.
 * Release old buffers on replacement and dispose on detach.
 * @public */
export interface PretableRemoteViewBudget {
  /** Live revision. Discard derived identity state when the source or permissions change.
   * Buffer reservations remain charged until explicitly released. */
  readonly identityRevision: number;
  readonly measurementCap: number;
  readonly projectionBudget: {
    reserve(bytes: number): (() => void) | undefined;
  };
  readonly viewportBudget: {
    reserve(bytes: number): (() => void) | undefined;
  };
  readonly measurementBudget: {
    /** Stage changed IDs and temporary storage. Commit once or cancel. */
    prepare(
      changes: readonly { readonly id: string; readonly bytes: number }[],
      removed: readonly string[] | "all",
      transientBytes: number,
    ): { commit(): boolean; cancel(): void } | undefined;
  };
  /** Atomically replace this grid's selection costs including variable-length keys.
   * Pass zeros when clearing selection. */
  setSelection(selectedIds: number, cellRanges: number, bytes: number): boolean;
  dispose(): void;
}
/** Counts only: never query keys, protected routes or records. @public */
export interface PretableRemoteDiagnostics {
  readonly scopes: number;
  readonly payloadEntries: number;
  readonly payloadBytes: number;
  readonly metadataBytes: number;
  readonly ingressBytes: number;
  readonly topology: number;
  readonly expansions: number;
  readonly stores: number;
  readonly active: number;
  readonly queued: number;
  readonly subscribers: number;
  readonly evidenceNodes: number;
  readonly listeners: number;
  readonly measurements: number;
  readonly selectedIds: number;
  readonly cellRanges: number;
  readonly capacity?: PretableRemoteCapacity;
}
/** Combined with getNotificationStatus for connection health. @public */
export interface PretableRemoteLiveSnapshot {
  readonly available: boolean;
  readonly paused: boolean;
  readonly pending: boolean;
  /** Following stopped until Refresh. */
  readonly recovery?: "structural" | "unavailable";
}
/** Shared by every view. Observe changes with the model subscription. @public */
export interface PretableRemoteLiveController {
  /** Referentially stable until the status changes. */
  getSnapshot(): PretableRemoteLiveSnapshot;
  pause(): void;
  resume(): void;
}
/** Explicit lifecycle; synchronous observations never dispatch or check expiry. @public */
export interface PretableRemoteModel<
  TRow extends object,
  TColumns,
> extends PretableRemoteReadHandle<TRow> {
  /** Observe via subscribe. Feed changes preserve the data snapshot. */
  getNotificationStatus(): PretableRemoteNotificationStatus;
  /** Present when requested, including when the provider lacks the capability. */
  readonly liveValues?: PretableRemoteLiveController;
  /** Available when an export adapter is configured. Subscribe separately for job updates. */
  readonly exportJob?: PretableRemoteExportController;
  getSnapshot(): PretableRemoteModelSnapshot<TRow>;
  readSlot(index: number): PretableRemoteSlot<TRow> | undefined;
  setQuery(query: PretableRemoteQuery<TColumns>): Promise<void>;
  refresh(): Promise<void>;
  demandViewport(viewport: PretableRemoteViewport): Promise<void>;
  setExpanded(id: string, expanded: boolean): boolean;
  requestSummary(scope: "filtered" | "all"): Promise<void>;
  retry(): Promise<void>;
  checkExpiry(): void;
  /** Register a grid or headless demand owner. Only views with hooks delay presentation. */
  registerView?(hooks?: PretableRemoteViewHooks<TRow>): PretableRemoteView;
  /** Create one independent accounting scope per mounted grid. */
  createViewBudget(): PretableRemoteViewBudget;
  getDiagnostics(): PretableRemoteDiagnostics;
  dispose(): void;
}
