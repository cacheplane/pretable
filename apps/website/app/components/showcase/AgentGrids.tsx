"use client";

import { PretableSurface } from "@pretable/react";
import { type ComponentType, type RefObject, useMemo } from "react";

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
import { GridPlaceholder } from "./GridPlaceholder";
import { PlaybackButton } from "./PlaybackButton";
import {
  MOUNT_AHEAD,
  SHOWCASE_GRID_HEIGHT,
  SHOWCASE_STAGE_HEIGHT,
  STAGE_FOOTER,
} from "./stage";
import { useInView } from "./useInView";
import { type StepLoop, useStepLoop } from "./useStepLoop";

type StageRef = RefObject<HTMLDivElement | null>;

/** The stage and its footer hold their size before and after the demo mounts. */
function LazyDemo({ Demo }: { Demo: ComponentType<{ stageRef: StageRef }> }) {
  const [ref, inView] = useInView<HTMLDivElement>(MOUNT_AHEAD);
  return (
    <div className="min-w-0" ref={ref}>
      {inView ? (
        <Demo stageRef={ref} />
      ) : (
        <>
          <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
            <GridPlaceholder />
          </DemoStage>
          <div aria-hidden className={STAGE_FOOTER} />
        </>
      )}
    </div>
  );
}

function LoopFooter({
  caption,
  subject,
  loop: { paused, toggle },
}: {
  caption: string;
  subject: string;
  loop: StepLoop;
}) {
  return (
    <div className={STAGE_FOOTER}>
      <div className="flex min-w-0 items-center">
        {/* Pulled out by its own padding, so the glyph meets the stage edge. */}
        <PlaybackButton
          className="-ml-3.5"
          onToggle={toggle}
          paused={paused}
          subject={subject}
        />
        <p className="text-caption text-muted">{caption}</p>
      </div>
    </div>
  );
}

/** Rows arrive one at a time, and each one's status changes in place. */
export function AgentTasksGrid() {
  return <LazyDemo Demo={TasksDemo} />;
}

function TasksDemo({ stageRef }: { stageRef: StageRef }) {
  const loop = useStepLoop(stageRef, {
    firstStep: TASK_FIRST_STEP,
    lastStep: TASK_LAST_STEP,
    stepMs: 900,
  });
  const rows = useMemo(() => tasksAt(loop.step), [loop.step]);
  const columns = useMemo(() => makeTaskColumns(), []);
  return (
    <>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        <PretableSurface
          ariaLabel="Agent tasks"
          columns={columns}
          getRowId={(row) => row.id}
          rows={rows}
          toolPanel={false}
          viewportHeight={SHOWCASE_GRID_HEIGHT}
        />
      </DemoStage>
      <LoopFooter
        caption="A scripted run, on a loop."
        loop={loop}
        subject="agent tasks"
      />
    </>
  );
}

/** Notes grow word by word, and each row grows with its text. */
export function AgentNotesGrid() {
  return <LazyDemo Demo={NotesDemo} />;
}

function NotesDemo({ stageRef }: { stageRef: StageRef }) {
  const loop = useStepLoop(stageRef, {
    firstStep: NOTE_FIRST_STEP,
    lastStep: NOTE_LAST_STEP,
    stepMs: 130,
  });
  const rows = useMemo(() => notesAt(loop.step), [loop.step]);
  const columns = useMemo(() => makeNoteColumns(), []);
  return (
    <>
      <DemoStage height={SHOWCASE_STAGE_HEIGHT}>
        <PretableSurface
          ariaLabel="Agent notes"
          columns={columns}
          getRowId={(row) => row.id}
          rows={rows}
          toolPanel={false}
          viewportHeight={SHOWCASE_GRID_HEIGHT}
        />
      </DemoStage>
      <LoopFooter
        caption="Scripted notes, word by word."
        loop={loop}
        subject="agent notes"
      />
    </>
  );
}
