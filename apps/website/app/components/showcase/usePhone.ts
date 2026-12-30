"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Whether a media query matches, following changes. `null` on the server and
 * while hydrating, when nobody can know.
 */
export function useMediaQuery(query: string): boolean | null {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia?.(query);
      list?.addEventListener("change", onChange);
      return () => list?.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore<boolean | null>(
    subscribe,
    () => window.matchMedia?.(query).matches ?? false,
    () => null,
  );
}

/** Whether the page is narrower than 768px. */
export function usePhone(): boolean | null {
  return useMediaQuery("(max-width: 767px)");
}
