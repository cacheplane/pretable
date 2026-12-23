import type {
  PretableRemoteError,
  PretableRemoteNotice,
  PretableRemoteNotificationStatus,
  PretableRemoteResult,
  PretableRemoteWatchedSession,
  PretableRemoteWatchRequest,
} from "./types";

type Message = PretableRemoteResult<PretableRemoteNotice>;
type Status = PretableRemoteNotificationStatus;
/** Private to the model. A cursor may advance during replay, but only a
 * caught-up watch can dispatch a pull. Never expose positions as UI status. */
export interface NotificationReplay {
  readonly cursor: string;
  readonly required?: string;
  readonly caughtUp: boolean;
  readonly reconnecting: boolean;
}
interface LiveWatch {
  /** Last linked cursor beyond the swap target, on this same stream. */
  readonly required?: string;
  /** Invalidate staging on reconnect, even when the public status is unchanged. */
  update(state: NotificationReplay): void;
}
type Subscription = {
  update?: LiveWatch["update"];
  required?: string;
  session: PretableRemoteWatchedSession;
  fail(error: PretableRemoteError): void;
  release(): void;
  status: Status;
  cursor: string;
  previous?: string;
  retries: number;
  retryAt: number;
};

const timeout = 45_000;
const retryDelays = [1000, 2000, 4000];

function utf8Length(value: string) {
  return /[\u0080-\uffff]/.test(value)
    ? new TextEncoder().encode(value).length
    : value.length;
}

export function validPositionIdentifier(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 256 &&
    utf8Length(value) <= 256
  );
}

// Copy only known own data properties. Never walk an arbitrary payload or
// stringify provider objects (they may carry accessors or a toJSON hook).
function fields(value: unknown, allowed: string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return;
  const record: Record<string, unknown> = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== "string" || !allowed.includes(key)) return;
    const property = Object.getOwnPropertyDescriptor(value, key);
    if (!property?.enumerable || !("value" in property)) return;
    record[key] = property.value;
  }
  return record;
}

function validate(input: unknown): Message | undefined {
  try {
    const result = fields(input, ["ok", "value", "error"]);
    if (!result || Object.keys(result).length !== 2) return;
    if (result.ok === false) {
      const error = fields(result.error, ["code", "scope", "retryAfterMs"]);
      if (!error) return;
      const { code, scope, retryAfterMs } = error;
      if (
        code === "unauthorized" &&
        (scope === "session" || scope === "range") &&
        !("retryAfterMs" in error)
      )
        return { ok: false, error: { code, scope: "session" } };
      if (
        code === "transient" &&
        !("scope" in error) &&
        (retryAfterMs === undefined ||
          (typeof retryAfterMs === "number" &&
            Number.isFinite(retryAfterMs) &&
            retryAfterMs >= 0))
      )
        return { ok: false, error: { code } };
      if (
        Object.keys(error).length === 1 &&
        (code === "timeout" ||
          code === "cancelled" ||
          code === "expired" ||
          code === "consistency")
      )
        return { ok: false, error: { code } };
      return;
    }
    if (result.ok !== true) return;
    const notice = fields(result.value, ["kind", "previous", "cursor"]);
    if (!notice) return;
    const { kind, previous, cursor } = notice;
    if (kind === "gap" && Object.keys(notice).length === 1)
      return { ok: true, value: { kind } };
    if (!validPositionIdentifier(cursor)) return;
    let value: PretableRemoteNotice;
    if (kind === "caught-up" && !("previous" in notice))
      value = { kind, cursor };
    else if (
      kind === "changed" &&
      validPositionIdentifier(previous) &&
      previous !== cursor
    )
      value = { kind, previous, cursor };
    else return;
    // Escaped control characters can overflow even a single short identifier.
    const message = { ok: true, value } as const;
    return utf8Length(JSON.stringify(message)) <= 1024 ? message : undefined;
  } catch {
    return;
  }
}

export function createNotificationWatch(
  watch: (request: PretableRemoteWatchRequest) => AsyncIterable<Message>,
  changed: (status: Status) => void,
  checkExpiry: () => void = () => {},
) {
  // A subscription spans reconnects. An attempt retains its physical permit
  // until both next() and return() settle, even after its subscription retires.
  let desired: Subscription | undefined;
  let physical: { owner: Subscription; retire(): void } | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  function arm(callback?: () => void, delay = 0) {
    clearTimeout(timer);
    timer = callback ? setTimeout(callback, Math.max(0, delay)) : undefined;
  }

  function replace(next?: Subscription) {
    const previous = desired;
    desired = next;
    arm();
    if (physical) {
      physical.retire();
    } else if (next) {
      connect(next);
    }
    if (previous && previous !== physical?.owner) previous.release();
  }

  function refreshRequired() {
    // Abort handlers can synchronously resume a paused model. First make the
    // retired cursor ineligible and respect any replacement this update starts.
    const owner = desired;
    try {
      owner?.update?.({
        cursor: owner.cursor,
        required: owner.required,
        caughtUp: false,
        reconnecting: false,
      });
    } finally {
      if (desired === owner) {
        replace();
        if (!disposed && !desired) changed("refresh-required");
      }
    }
  }

  function connect(owner: Subscription) {
    const controller = new AbortController();
    let iterator: AsyncIterator<Message> | undefined;
    let closing: Promise<void> | undefined;
    let closeDeadline = 0;
    let resume: (() => void) | undefined;
    let caughtUp = false;
    // Changes before the required edge belong only to this attempt. Abandoning
    // it must leave the subscription positioned at the accepted session.
    let { cursor, previous } = owner;
    let deadline = performance.now() + timeout;
    physical = { owner, retire };

    function retire() {
      if (!closing) {
        closeDeadline = performance.now() + timeout;
        // Defer until any reentrant provider setup has returned its iterator.
        closing = Promise.resolve().then(async () => {
          try {
            await iterator?.return?.();
          } catch {
            // A rejected close still settles the physical operation.
          }
        });
      }
      if (desired) arm(refreshRequired, closeDeadline - performance.now());
      else arm();
      resume?.();
      controller.abort();
    }

    function publish(status: Status) {
      if (desired !== owner || owner.status === status) return;
      owner.status = status;
      changed(status);
    }

    function updateReplay() {
      if (desired === owner)
        owner.update?.({
          cursor: owner.cursor,
          required: owner.required,
          caughtUp,
          reconnecting: owner.retries > 0,
        });
    }

    function reconnect() {
      if (closing) return;
      const delay = retryDelays[owner.retries++];
      if (delay === undefined) return refreshRequired();
      owner.retryAt = performance.now() + delay;
      caughtUp = false;
      // Invalidate staged pulls before provider abort handlers can reenter.
      try {
        updateReplay();
      } finally {
        retire();
      }
      publish(
        owner.previous || owner.required
          ? "updates-reconnecting"
          : "reconnecting",
      );
    }

    function failSession(error: PretableRemoteError) {
      // Let the controller remove protected data before provider abort listeners
      // can inspect it. A controller callback may also replace this subscription.
      try {
        if (!disposed) owner.fail(error);
      } finally {
        if (desired === owner) replace();
      }
    }

    function accept(input: unknown) {
      const result = validate(input);
      // A pending read can report revocation even after abort. The session
      // controller checks whether that exact result is still displayed.
      if (result && !result.ok && result.error.code === "unauthorized")
        return failSession(result.error);
      if (closing) return;
      checkExpiry();
      if (closing) return;
      if (!result) return refreshRequired();
      if (!result.ok) {
        const { code } = result.error;
        if (code === "expired" || code === "consistency")
          return failSession(result.error);
        return reconnect();
      }
      if (performance.now() >= deadline) return reconnect();
      const notice = result.value;
      if (notice.kind === "gap") return refreshRequired();
      if (notice.kind === "caught-up") {
        if (owner.required || notice.cursor !== cursor) return reconnect();
        caughtUp = true;
        owner.retries = 0;
        deadline = performance.now() + timeout;
        updateReplay();
        publish(owner.previous ? "updates-available" : "watching");
        return;
      }
      if (notice.previous === previous && notice.cursor === cursor) return;
      if (notice.previous !== cursor) return reconnect();
      previous = notice.previous;
      cursor = notice.cursor;
      if (owner.required && cursor !== owner.required) return;
      owner.required = undefined;
      owner.previous = previous;
      owner.cursor = cursor;
      updateReplay();
      if (caughtUp) deadline = performance.now() + timeout;
      publish(owner.retries ? "updates-reconnecting" : "updates-available");
    }

    // An advancing deadline need not allocate another timer for every notice.
    function checkDeadline() {
      const remaining = deadline - performance.now();
      if (remaining <= 0) reconnect();
      else arm(checkDeadline, remaining);
    }

    async function run() {
      await Promise.resolve();
      try {
        if (closing) return;
        checkExpiry();
        if (closing) return;
        const { session } = owner;
        iterator = watch({
          session,
          after: { streamId: session.changes.streamId, cursor },
          signal: controller.signal,
        })[Symbol.asyncIterator]();
        let batch = 0;
        while (!closing) {
          if (performance.now() >= deadline) return reconnect();
          if (batch === 64) {
            await new Promise<void>((done) => {
              resume = done;
              arm(done);
            });
            resume = undefined;
            batch = 0;
            continue;
          }
          if (batch === 0) checkDeadline();
          if (closing) return;
          const step = await iterator.next();
          if (step.done) return reconnect();
          accept(step.value);
          batch++;
        }
      } catch {
        reconnect();
      } finally {
        await closing;
        // After suspension, a settled read can run before its overdue timer.
        if (desired && performance.now() >= closeDeadline) refreshRequired();
        physical = undefined;
        arm();
        if (desired !== owner) owner.release();
        if (!physical && desired) {
          const next = desired;
          const remaining = next.retryAt - performance.now();
          if (remaining > 0) arm(() => connect(next), remaining);
          else connect(next);
        }
      }
    }

    void run();
  }

  return {
    start(
      session: PretableRemoteWatchedSession,
      fail: Subscription["fail"],
      release: Subscription["release"],
      live?: LiveWatch,
    ) {
      if (disposed) return release();
      replace({
        session,
        fail,
        release,
        cursor: session.changes.cursor,
        required: live?.required,
        update: live?.update,
        retries: 0,
        retryAt: 0,
        status: "checking",
      });
    },
    stop() {
      replace();
    },
    dispose() {
      disposed = true;
      replace();
    },
  };
}
