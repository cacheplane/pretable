import {
  createRemoteModel,
  type PretableRemoteModel,
  type PretableRemoteModelOptions,
  type PretableRemoteProvider,
  type PretableRemoteQuery,
} from "@pretable/core";
import { useEffect, useLayoutEffect, useState } from "react";

import { useDisposeOnUnmount } from "../use-dispose-on-unmount";

/**
 * Supply an application-owned model or let React own a model for this provider
 * and query. Keep provider, adapter and callback identities stable. Changing
 * them, model settings, source or authorization scope creates a fresh model.
 * @public
 */
export type PretableRemoteInput<TRow extends object, TColumns> =
  | {
      readonly remoteModel: PretableRemoteModel<TRow, TColumns>;
      readonly remoteProvider?: never;
      readonly remoteQuery?: never;
      readonly remoteOptions?: never;
    }
  | {
      readonly remoteProvider: PretableRemoteProvider<TRow, TColumns>;
      readonly remoteQuery: PretableRemoteQuery<TColumns>;
      readonly remoteOptions?: PretableRemoteModelOptions;
      readonly remoteModel?: never;
    };

function sameOptions(
  a: PretableRemoteModelOptions = {},
  b: PretableRemoteModelOptions = {},
) {
  if (a === b) return true;
  const limits = { ...a.limits, ...b.limits };
  return (
    a.notifications === b.notifications &&
    a.liveValues === b.liveValues &&
    a.exportAdapter === b.exportAdapter &&
    a.blockSize === b.blockSize &&
    a.estimateResponseBytes === b.estimateResponseBytes &&
    a.now === b.now &&
    (Object.keys(limits) as (keyof typeof limits)[]).every(
      (key) => a.limits?.[key] === b.limits?.[key],
    )
  );
}

// Match the core query validator. An accessor or missing scope cannot
// establish permission to retain the preceding view.
function scopeField(
  query: object | undefined,
  key: "source" | "authScope",
): string | undefined {
  if (!query) return;
  try {
    const field = Object.getOwnPropertyDescriptor(query, key);
    if (typeof field?.value === "string") return field.value;
  } catch {
    // A malformed query is rejected by setQuery after commit.
  }
}

export function useRemoteModel<TRow extends object, TColumns>(
  input: PretableRemoteInput<TRow, TColumns>,
): PretableRemoteModel<TRow, TColumns> | undefined {
  const { remoteProvider, remoteQuery, remoteOptions } = input;
  const source = scopeField(remoteQuery, "source");
  const authScope = scopeField(remoteQuery, "authScope");
  function createOwner() {
    return {
      remoteProvider,
      remoteOptions,
      source,
      authScope,
      model: remoteProvider && createRemoteModel(remoteProvider, remoteOptions),
    };
  }
  // Construction is inert. Switch before any consumer can read the previous
  // scope, even during a render that React subsequently abandons.
  const [owner, setOwner] = useState(createOwner);
  let current = owner;
  if (
    owner.remoteProvider !== remoteProvider ||
    owner.source !== source ||
    owner.authScope !== authScope ||
    !sameOptions(owner.remoteOptions, remoteOptions)
  ) {
    current = createOwner();
    setOwner(current);
  }
  const owned = current.model;
  useDisposeOnUnmount(owned);
  useLayoutEffect(() => {
    if (owned && remoteQuery) void owned.setQuery(remoteQuery);
  }, [owned, remoteQuery]);
  // The headless model keeps snapshot reads pure. Drive its explicit clock
  // even when an idle viewport has no reads or notifications in flight.
  const now = remoteOptions?.now ?? Date.now;
  useEffect(() => {
    if (!owned) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let deadline: number | undefined;
    const schedule = () => {
      const status = owned.getStatus();
      const expiresAt =
        status.state === "ready" ? status.session.expiresAt : undefined;
      if (expiresAt === deadline) return;
      clearTimeout(timer);
      deadline = expiresAt;
      if (expiresAt === undefined) return;
      timer = setTimeout(
        () => {
          deadline = undefined;
          owned.checkExpiry();
          schedule();
        },
        Math.min(2_147_483_647, Math.max(0, expiresAt - now())),
      );
    };
    const unsubscribe = owned.subscribe(schedule);
    schedule();
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [owned, now]);
  return input.remoteModel ?? owned;
}
