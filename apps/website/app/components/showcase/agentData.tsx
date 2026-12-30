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
  ["Read the test", "triage", "Done"],
  ["Find the cause", "triage", "Done"],
  ["Draft a fix", "coder", "Done"],
  ["Run the tests", "runner", "Done"],
  ["Change the API", "coder", "Needs review"],
  ["Update docs", "writer", "Done"],
  ["Open the PR", "coder", "Done"],
];

/** How many later rows arrive before a task settles. */
const RUNNING_STEPS = 2;

/** The loop opens on a table that is mostly full. */
export const TASK_FIRST_STEP = 4;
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

/** A phone drops the agent, so the status that changes stays in view. */
export function makeTaskColumns({
  phone = false,
}: { phone?: boolean } = {}): PretableColumn<AgentTask>[] {
  return [
    {
      id: "task",
      header: "Task",
      flex: 1,
      minWidthPx: phone ? 96 : 220,
      value: (row) => row.task,
    },
    ...(phone
      ? []
      : [
          {
            id: "agent",
            header: "Agent",
            widthPx: 88,
            value: (row: AgentTask) => row.agent,
          },
        ]),
    {
      id: "status",
      header: "Status",
      widthPx: phone ? 118 : 142,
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
    "Renewal is due in March. Usage doubled after a second team joined, so seats will run out first.",
  ],
  [
    "Contoso",
    "Two support tickets are open, both about exports. Neither blocks the renewal.",
  ],
  [
    "Fabrikam",
    "The main contact left in October and nobody has replied since. Find a new name before sending the quote.",
  ],
  [
    "Tailspin",
    "Asked for a longer trial. Usage is steady, so two more weeks is low risk.",
  ],
];

const NOTE_WORDS = NOTES.map(([, note]) => note.split(" "));

/** Before the first word. */
export const NOTE_BLANK_STEP = -1;
/** The loop opens with the first two notes written. */
export const NOTE_FIRST_STEP = NOTE_WORDS.slice(0, 2).flat().length;
export const NOTE_LAST_STEP = NOTE_WORDS.flat().length - 1;

/**
 * Every account is listed from the start. One word per step fills in its note,
 * one note at a time.
 */
export function notesAt(step: number): AgentNote[] {
  let left = step + 1;
  return NOTES.map(([account], index) => {
    const words = NOTE_WORDS[index]!;
    const shown = Math.min(words.length, Math.max(0, left));
    left -= shown;
    return {
      id: `note-${index + 1}`,
      account,
      note: words.slice(0, shown).join(" "),
    };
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
