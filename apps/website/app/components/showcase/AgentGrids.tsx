"use client";

import { PretableSurface } from "@pretable/react";
import { type RefObject, useMemo } from "react";

import { DemoStage } from "../ui/Panel";
import {
  makeNoteColumns,
  makeTaskColumns,
  NOTE_FIRST_STEP,
  NOTE_LAST_STEP,
  notesAt,
  TASK_FIRST_STEP,
  TASK_LAST_STEP,
  tasksAt,
} from "./agentData";
import { SHOWCASE_GRID_HEIGHT, SHOWCASE_STAGE_HEIGHT } from "./stage";
import { useInView } from "./useInView";
import { useStepLoop } from "./useStepLoop";

type StageRef = RefObject<HTMLDivElement | null>;

/** Rows arrive one at a time, and each one's status changes in place. */
export function AgentTasksGrid() {
  const [ref, inView] = useInView<HTMLDivElement>();
  return (
    <div className="min-w-0" ref={ref}>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        {inView ? <TasksSurface stageRef={ref} /> : null}
      </DemoStage>
    </div>
  );
}

function TasksSurface({ stageRef }: { stageRef: StageRef }) {
  const step = useStepLoop(stageRef, {
    firstStep: TASK_FIRST_STEP,
    lastStep: TASK_LAST_STEP,
    stepMs: 900,
  });
  const rows = useMemo(() => tasksAt(step), [step]);
  const columns = useMemo(() => makeTaskColumns(), []);
  return (
    <PretableSurface
      ariaLabel="Agent tasks"
      columns={columns}
      getRowId={(row) => row.id}
      rows={rows}
      toolPanel={false}
      viewportHeight={SHOWCASE_GRID_HEIGHT}
    />
  );
}

/** Notes grow word by word, and each row grows with its text. */
export function AgentNotesGrid() {
  const [ref, inView] = useInView<HTMLDivElement>();
  return (
    <div className="min-w-0" ref={ref}>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        {inView ? <NotesSurface stageRef={ref} /> : null}
      </DemoStage>
    </div>
  );
}

function NotesSurface({ stageRef }: { stageRef: StageRef }) {
  const step = useStepLoop(stageRef, {
    firstStep: NOTE_FIRST_STEP,
    lastStep: NOTE_LAST_STEP,
    stepMs: 130,
  });
  const rows = useMemo(() => notesAt(step), [step]);
  const columns = useMemo(() => makeNoteColumns(), []);
  return (
    <PretableSurface
      ariaLabel="Agent notes"
      columns={columns}
      getRowId={(row) => row.id}
      rows={rows}
      toolPanel={false}
      viewportHeight={SHOWCASE_GRID_HEIGHT}
    />
  );
}
