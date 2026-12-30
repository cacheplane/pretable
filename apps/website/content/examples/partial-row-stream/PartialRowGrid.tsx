"use client";

import { connectPartialStream } from "@pretable/stream-adapter";
import { PretableSurface, useDisposeOnUnmount } from "@pretable/react";
import { createLocalRowModel } from "@pretable/core";
import { useEffect, useMemo, useRef } from "react";

import { columns, type MessageRow } from "./columns";
import { scriptedFirstReply, scriptedSecondReply } from "./scripted-partials";

export function PartialRowGrid({
  instant = false,
  paused = false,
  onDone,
}: {
  instant?: boolean;
  paused?: boolean;
  onDone?: () => void;
}) {
  const live = useRef({ paused, onDone });
  useEffect(() => {
    live.current = { paused, onDone };
  });

  const rowModel = useMemo(
    () =>
      createLocalRowModel({
        // "msg-1" is seeded here, before any stream connects — the "seed
        // the row first" pattern. connectPartialStream never creates a
        // row on its own; without a row to find, every partial for an
        // unseeded id is reported through onIssue instead of applied.
        rows: [{ id: "msg-1", role: "assistant", content: "", tokens: 0 }],
        columns,
        getRowId: (row) => row.id,
      }),
    [],
  );

  useEffect(() => {
    let disposed = false;
    const playback = {
      instant,
      isPaused: () => live.current.paused && !disposed,
    };

    // "msg-1" already exists, so this connection only ever patches it.
    const seeded = connectPartialStream(
      rowModel,
      scriptedFirstReply(playback),
      {
        rowId: "msg-1",
      },
    );

    // "msg-2" does not exist yet. The first partial for it is reported
    // through onIssue as an "unknown-update-id" issue; createRow then
    // turns that partial's accumulated changes into the new row. Every
    // later partial for "msg-2" is a normal update from there on.
    const created = connectPartialStream(
      rowModel,
      scriptedSecondReply(playback),
      {
        rowId: "msg-2",
        onIssue: (issue) => {
          console.warn(`[partial-row-stream] ${issue.code}: ${issue.rowId}`);
        },
        createRow: (partial, id): MessageRow => ({
          id,
          role: "assistant",
          content: partial.content ?? "",
          tokens: partial.tokens ?? 0,
        }),
      },
    );

    void Promise.all([seeded.done, created.done]).then(() => {
      if (!disposed) live.current.onDone?.();
    });

    return () => {
      disposed = true;
      seeded.dispose();
      created.dispose();
    };
  }, [instant, rowModel]);

  // NOT `useEffect(() => () => rowModel.dispose())`: StrictMode rehearses an
  // unmount in dev, `useMemo` hands the same model back to the remount, and the
  // grid then renders nothing at all. `useDisposeOnUnmount` defers the disposal
  // by a microtask so a remount can cancel it.
  useDisposeOnUnmount(rowModel);

  return (
    <PretableSurface
      ariaLabel="Partial row stream"
      model={rowModel}
      viewportHeight={220}
    />
  );
}
