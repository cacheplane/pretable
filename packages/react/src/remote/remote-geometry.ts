import { RemoteLayoutAdapter } from "@pretable-internal/renderer-dom";
import type {
  PretableRemoteModelSnapshot,
  PretableRemotePreparedFrame,
  PretableRemoteSignal,
  PretableRemoteViewBudget,
} from "@pretable/core";

/** One projection with an independent measurement ledger. Preparing a live
 * replacement must never evict measurements or viewport buffers still on screen. */
export class RemoteGeometry<Row extends object> {
  readonly layout: RemoteLayoutAdapter<Row>;
  private current: (() => void)[] = [];
  private staged: (() => void)[] = [];
  requestedTop = 0;

  constructor(
    private readonly budget: PretableRemoteViewBudget,
    estimate: number,
  ) {
    this.layout = new RemoteLayoutAdapter<Row>({
      ...budget,
      estimate,
      reserveViewport: (bytes, top) => {
        this.requestedTop = top;
        const release = budget.viewportBudget.reserve(bytes);
        if (!release) {
          for (const rollback of this.staged) rollback();
          this.staged = [];
          return false;
        }
        this.staged.push(release);
        return true;
      },
    });
  }

  accept() {
    if (!this.staged.length) return;
    for (const release of this.current) release();
    this.current = this.staged;
    this.staged = [];
  }

  dispose() {
    this.layout.dispose();
    this.budget.dispose();
    this.current = [];
    this.staged = [];
  }
}

export function advanceLayout(candidate: { advance(units: number): boolean }) {
  const start = performance.now();
  for (let slice = 0; slice < 8; slice++) {
    if (candidate.advance(128)) return true;
    if (performance.now() - start >= 2) break;
  }
  return false;
}

// Finalize the entire layout in private, including viewport reservations.
// No fallible mutation of the displayed geometry remains at the model swap.
export function prepareSuccessor<Row extends object>(
  snapshot: PretableRemoteModelSnapshot<Row>,
  signal: PretableRemoteSignal,
  geometry: RemoteGeometry<Row>,
  predecessor: RemoteLayoutAdapter<Row> | undefined,
  ready: () => boolean,
  install: () => void,
): Promise<PretableRemotePreparedFrame> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let closed = false;
    function close() {
      closed = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", abort);
    }
    function cancel() {
      if (closed) return;
      close();
      geometry.dispose();
    }
    function abort() {
      cancel();
      reject(new Error("Remote frame cancelled"));
    }
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    let candidate: ReturnType<typeof geometry.layout.prepare>;
    function advance() {
      try {
        candidate ??= geometry.layout.prepare(snapshot, predecessor);
        if (!advanceLayout(candidate)) {
          timer = setTimeout(advance, 0);
          return;
        }
        const prior = predecessor?.getState();
        if (!candidate.commit()) throw new RangeError("Remote layout capacity");
        geometry.accept();
        resolve({
          ready: () => !closed && prior === predecessor?.getState() && ready(),
          commit() {
            if (closed) return;
            close();
            install();
          },
          cancel,
        });
      } catch (error) {
        cancel();
        reject(error);
      }
    }
    advance();
  });
}
