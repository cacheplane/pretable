import { useRef, useState, type ClipboardEvent } from "react";
import type {
  PretableRemoteModel,
  PretableRemoteModelSnapshot,
} from "@pretable/core";
import type { PretableCsvFile } from "../csv";
import { defaultSaveFile } from "../save-file";
import type { compileValueFormatters } from "../value-formatting";
import type { ReadColumn } from "./remote-text";
import type { Cell, Rectangle, LeafId } from "./selection";
import { remoteCopy, remoteCsv } from "./remote-serialization";

export function useRemoteTransfer<Row extends object, Columns>(
  model: PretableRemoteModel<Row, Columns>,
  source: {
    snapshot: PretableRemoteModelSnapshot<Row>;
    columns: readonly ReadColumn<Row>[];
    formatters: ReturnType<typeof compileValueFormatters>;
    aggregateId: (id: string) => string;
  },
  selection: { range?: Rectangle; selectedIds: readonly LeafId[] },
  focused: Cell | undefined,
  saveFile?: (file: PretableCsvFile) => void | Promise<void>,
) {
  const { snapshot } = source;
  const current = () => {
    model.checkExpiry();
    return (
      snapshot.status.state === "ready" && snapshot === model.getSnapshot()
    );
  };
  const request = useRef(0);
  const [notice, setNotice] = useState({
    model,
    generation: snapshot.generation,
    message: "",
  });
  if (notice.model !== model || notice.generation !== snapshot.generation)
    setNotice({ model, generation: snapshot.generation, message: "" });
  function report(message: string) {
    setNotice({ model, generation: snapshot.generation, message });
  }
  function onCopy(event: ClipboardEvent<HTMLElement>) {
    if (event.defaultPrevented) return;
    event.preventDefault();
    if (snapshot !== model.getSnapshot()) return;
    request.current++;
    try {
      const data =
        current() && remoteCopy({ ...source, range: selection.range, focused });
      // A custom formatter can synchronously refresh or revoke the result.
      if (!data || !current())
        return report("Selected data is not loaded. Nothing copied.");
      event.clipboardData.setData("text/plain", data.text);
      event.clipboardData.setData("text/html", data.html);
      report("Copied.");
    } catch {
      report("Could not copy selected data.");
    }
  }
  async function exportLoaded(selected: boolean) {
    if (!current()) return;
    const ticket = ++request.current;
    try {
      const result = remoteCsv({
        ...source,
        selectedIds: selected ? selection.selectedIds : undefined,
      });
      if (!current()) return;
      if (!result)
        return report(
          selected
            ? "No loaded selected rows to export."
            : "No loaded rows to export.",
        );
      if (saveFile) await saveFile(result.file);
      else defaultSaveFile(result.file, { fileName: result.filename });
      if (
        ticket === request.current &&
        snapshot.generation === model.getSnapshot().generation
      )
        report(result.message);
    } catch {
      if (
        ticket === request.current &&
        snapshot.generation === model.getSnapshot().generation
      )
        report("Could not export loaded rows.");
    }
  }
  return { onCopy, exportLoaded, announcement: notice.message };
}
