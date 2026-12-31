import { expect, test } from "vitest";
import {
  createColumnHelper,
  prepareLocalRowModel,
  type PretablePreparationPhase,
} from "../index";

const columns = [
  createColumnHelper<{ id: number; code: string }>().accessor("code", {
    type: "text",
  }),
] as const;
const rows = [{ id: 42, code: "west" }];

test("prepares a usable model with the requested ID and reports phases", async () => {
  const phases: PretablePreparationPhase[] = [];
  const pending = prepareLocalRowModel(
    { rows, columns, getRowId: (row) => row.code },
    { onPhaseChange: (phase) => phases.push(phase) },
  );
  expect(phases).toEqual([]);
  const model = await pending;
  expect(phases).toEqual([
    "validating",
    "evaluating",
    "indexing",
    "finalizing",
  ]);
  expect(model.getState().snapshot.firstDataRow()?.rowId).toBe("west");
  model.dispose();
});

test("forwards cancellation to preparation", async () => {
  const controller = new AbortController();
  const pending = prepareLocalRowModel(
    { rows, columns },
    { signal: controller.signal },
  );
  controller.abort(new Error("cancelled"));
  await expect(pending).rejects.toBe(controller.signal.reason);
});
