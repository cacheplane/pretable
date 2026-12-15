import { Refusal } from "./budget";
import { createHistory, type ExternalChange } from "./controller";
import type { PretableRowId } from "../column-types";
import type { PretableRowModel } from "../types";
import type {
  PretableHistoryBatch,
  PretableHistoryController,
  PretableRowsHistoryOptions,
} from "./types";

/** Authorization and optional forward normalization for one local model. @public */
export type PretableModelHistoryOptions<Id extends PretableRowId> = Pick<
  PretableRowsHistoryOptions<object, Id>,
  "owner" | "policy" | "normalize"
> & {
  readonly getRow?: never;
  readonly getRowId?: never;
  readonly getVersion?: never;
  readonly compareAndSwap?: never;
  readonly write?: never;
};

/** One model's live, shared controller. @public */
export interface PretableModelHistoryController<
  Row extends object,
  Id extends PretableRowId,
> extends PretableHistoryController<Row, Id, "model"> {
  /** False for a different model or a disposed or superseded controller. */
  isForModel(model: object): boolean;
}

/**
 * Bind history to a local model. Share the returned controller between surfaces.
 * The model owns the store and rejects application lookup and writer callbacks.
 * Binding the same owner twice throws. A different owner replaces the current
 * binding, disposing the old controller and revoking its pending requests.
 * @public
 */
export function createModelHistory<
  Row extends object,
  Id extends PretableRowId,
  Columns,
>(
  model: PretableRowModel<Row, Id, Columns>,
  options: PretableModelHistoryOptions<Id>,
): PretableModelHistoryController<Row, Id> {
  // Use the model's implementation even across separate ESM and CJS bundles.
  const local = model as typeof model & {
    ɵcreateHistory?(
      options: PretableModelHistoryOptions<Id>,
    ): PretableModelHistoryController<Row, Id>;
  };
  if (!local.ɵcreateHistory)
    throw new TypeError("History requires a local row model.");
  return local.ɵcreateHistory(options);
}

export interface ModelHistoryBinding<
  Row extends object,
  Id extends PretableRowId,
> {
  owner: number | string;
  controller: PretableModelHistoryController<Row, Id>;
  prepareExternalChange: () => ExternalChange<Id> | undefined;
}

interface ModelHost<Row extends object, Id extends PretableRowId> {
  model: object;
  getRow: (id: Id) => Row | undefined;
  getRowId: (row: Row) => Id;
  replace: (
    rows: PretableHistoryBatch<Row, Id>["rows"],
    validate: () => void,
  ) => boolean;
  write: (confirm: () => boolean) => void;
  detach: () => void;
}

export function bindModelHistory<Row extends object, Id extends PretableRowId>(
  options: PretableModelHistoryOptions<Id>,
  source: ModelHost<Row, Id>,
  previous?: ModelHistoryBinding<Row, Id>,
): ModelHistoryBinding<Row, Id> {
  for (const key of [
    "getRow",
    "getRowId",
    "getVersion",
    "compareAndSwap",
    "write",
  ]) {
    if (key in options)
      throw new TypeError(
        `Model history cannot use application option ${key}.`,
      );
  }
  const { owner, policy, normalize } = options;
  if (previous && Object.is(owner, previous.owner))
    throw new TypeError("This model already has history for this owner.");
  let host: ModelHost<Row, Id> | undefined = source;
  let swapping = false;
  const { controller, prepareExternalChange } = createHistory<Row, Id, "model">(
    {
      owner,
      policy,
      normalize,
      getRow: (id) => host?.getRow(id),
      getRowId: (row) => host!.getRowId(row),
      compareAndSwap(batch) {
        if (!host) return false;
        swapping = true;
        try {
          return host.replace(batch.rows, () => {
            const epoch =
              policy === "allow-all" ? undefined : policy.generation();
            if (
              !Object.is(epoch, batch.policyGeneration) ||
              !Object.is(owner, options.owner) ||
              policy !== options.policy
            ) {
              throw new Refusal("stale");
            }
          });
        } finally {
          swapping = false;
        }
      },
      write(_proposal, confirm) {
        host?.write(confirm);
      },
    },
    "model",
  );
  const bound: PretableModelHistoryController<Row, Id> = Object.freeze({
    ...controller,
    isForModel: (candidate: object) => !!host && candidate === host.model,
    dispose() {
      if (swapping || !host) return;
      host.detach();
      host = undefined;
      controller.dispose();
    },
  });
  previous?.controller.dispose();
  return { owner, controller: bound, prepareExternalChange };
}
