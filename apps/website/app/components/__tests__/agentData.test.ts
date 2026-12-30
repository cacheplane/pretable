import { describe, expect, it } from "vitest";

import {
  NOTE_FIRST_STEP,
  NOTE_LAST_STEP,
  notesAt,
  TASK_FIRST_STEP,
  TASK_LAST_STEP,
  tasksAt,
} from "../showcase/agentData";

describe("tasksAt", () => {
  it("adds one row per step without touching the ids above it", () => {
    const before = tasksAt(TASK_FIRST_STEP);
    const after = tasksAt(TASK_FIRST_STEP + 1);
    expect(after).toHaveLength(before.length + 1);
    expect(after.slice(0, before.length).map((row) => row.id)).toEqual(
      before.map((row) => row.id),
    );
  });

  it("settles every row by the last step", () => {
    expect(tasksAt(TASK_FIRST_STEP).at(-1)?.status).toBe("Running");
    const last = tasksAt(TASK_LAST_STEP).map((row) => row.status);
    expect(last).not.toContain("Running");
    expect(last).toContain("Needs review");
  });
});

describe("notesAt", () => {
  it("grows one note by one word per step", () => {
    const before = notesAt(NOTE_FIRST_STEP);
    const after = notesAt(NOTE_FIRST_STEP + 1);
    expect(after[0]).toEqual(before[0]);
    expect(after[1]!.note.startsWith(`${before[1]!.note} `)).toBe(true);
    expect(after[1]!.note.split(" ")).toHaveLength(
      before[1]!.note.split(" ").length + 1,
    );
  });

  it("ends on whole notes and no earlier", () => {
    const whole = notesAt(Number.MAX_SAFE_INTEGER);
    expect(notesAt(NOTE_LAST_STEP)).toEqual(whole);
    expect(notesAt(NOTE_LAST_STEP - 1)).not.toEqual(whole);
  });
});
