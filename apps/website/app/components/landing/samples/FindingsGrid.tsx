import { createColumnHelper, createLocalRowModel } from "@pretable/core";
import { PretableSurface, useDisposeOnUnmount } from "@pretable/react";
import {
  connectElementStream,
  parseElementStream,
} from "@pretable/stream-adapter";
import { useEffect, useMemo } from "react";

interface Finding {
  id: string;
  source: string;
  text: string;
}

const column = createColumnHelper<Finding>();
const columns = [
  column.accessor("source", { type: "text", header: "Source" }),
  column.accessor("text", { type: "text", header: "Text", wrap: true }),
] as const;

export function FindingsGrid({
  openStream,
}: {
  // Pieces of one JSON array, as a model sends them.
  openStream: () => AsyncIterable<string>;
}) {
  const model = useMemo(
    () => createLocalRowModel({ rows: [], columns, getRowId: (r) => r.id }),
    [],
  );
  useDisposeOnUnmount(model);

  useEffect(() => {
    const rows = parseElementStream<Finding>(openStream());
    const connection = connectElementStream(model, rows);
    connection.done.catch((error) => console.error("Stream failed", error));
    return () => connection.dispose();
  }, [model, openStream]);

  return (
    <PretableSurface ariaLabel="Findings" model={model} viewportHeight={480} />
  );
}
