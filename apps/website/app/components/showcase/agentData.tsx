import {
  PretableStatus,
  type PretableColumn,
  type PretableStatusTone,
} from "@pretable/react";

/**
 * Scripted agent output. Each `...At(step)` is a pure function of the step, so
 * a loop, a test and the reduced-motion still all read the same frames.
 */

type TaskStatus = "Running" | "Done" | "Needs review";

export interface AgentTask extends Record<string, unknown> {
  id: string;
  task: string;
  agent: string;
  status: TaskStatus;
}

const TASKS: readonly (readonly [string, string, TaskStatus])[] = [
  ["Read the failing test", "triage", "Done"],
  ["Find the commit that broke it", "triage", "Done"],
  ["Draft a fix", "coder", "Done"],
  ["Run the unit tests", "runner", "Done"],
  ["Change the public type", "coder", "Needs review"],
  ["Open a pull request", "coder", "Done"],
];

/** How many later rows arrive before a task settles. */
const RUNNING_STEPS = 2;

/** Loops open on a table that already has rows in it. */
export const TASK_FIRST_STEP = 2;
export const TASK_LAST_STEP = TASKS.length - 1 + RUNNING_STEPS;

/** Row `i` arrives at step `i` as running, and settles two steps later. */
export function tasksAt(step: number): AgentTask[] {
  return TASKS.slice(0, step + 1).map(([task, agent, settled], index) => ({
    id: `task-${index + 1}`,
    task,
    agent,
    status: step >= index + RUNNING_STEPS ? settled : "Running",
  }));
}

const STATUS_TONE: Record<TaskStatus, PretableStatusTone> = {
  Running: "info",
  Done: "positive",
  "Needs review": "warning",
};

export function makeTaskColumns(): PretableColumn<AgentTask>[] {
  return [
    {
      id: "task",
      header: "Task",
      flex: 1,
      minWidthPx: 220,
      value: (row) => row.task,
    },
    { id: "agent", header: "Agent", widthPx: 88, value: (row) => row.agent },
    {
      id: "status",
      header: "Status",
      widthPx: 144,
      value: (row) => row.status,
      render: ({ row }) => (
        <PretableStatus tone={STATUS_TONE[row.status]}>
          {row.status}
        </PretableStatus>
      ),
    },
  ];
}

export interface AgentNote extends Record<string, unknown> {
  id: string;
  account: string;
  note: string;
}

const NOTES: readonly (readonly [string, string])[] = [
  [
    "Northwind",
    "Renewal is due in March. Usage doubled after the second team joined, so the current plan runs out of seats before then.",
  ],
  [
    "Contoso",
    "Two support tickets are open, both about exports. Neither blocks the renewal.",
  ],
  [
    "Fabrikam",
    "The main contact left in October and nobody has replied since. Ask the account owner for a new name before sending the quote, and hold the discount until then.",
  ],
];

const NOTE_WORDS = NOTES.map(([, note]) => note.split(" "));

export const NOTE_FIRST_STEP = NOTE_WORDS[0]!.length;
export const NOTE_LAST_STEP = NOTE_WORDS.flat().length - 1;

/** One word per step, one note at a time. A row exists once it has a word. */
export function notesAt(step: number): AgentNote[] {
  let left = step + 1;
  return NOTES.flatMap(([account], index) => {
    const words = NOTE_WORDS[index]!;
    const shown = Math.min(words.length, Math.max(0, left));
    left -= shown;
    return shown === 0
      ? []
      : [
          {
            id: `note-${index + 1}`,
            account,
            note: words.slice(0, shown).join(" "),
          },
        ];
  });
}

export function makeNoteColumns(): PretableColumn<AgentNote>[] {
  return [
    {
      id: "account",
      header: "Account",
      widthPx: 96,
      value: (row) => row.account,
    },
    {
      id: "note",
      header: "Note",
      flex: 1,
      minWidthPx: 140,
      wrap: true,
      value: (row) => row.note,
    },
  ];
}
