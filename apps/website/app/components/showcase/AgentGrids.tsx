"use client";

import { PretableSurface } from "@pretable/react";
import { type ComponentType, type RefObject, useMemo, useRef } from "react";

import { useLaidOut } from "../landing/usePlayback";
import { useStageHeight } from "../landing/useStageHeight";
import { DemoStage, type DemoStageProps } from "../ui/Panel";
import {
  makeNoteColumns,
  makeTaskColumns,
  NOTE_BLANK_STEP,
  NOTE_FIRST_STEP,
  NOTE_LAST_STEP,
  notesAt,
  TASK_FIRST_STEP,
  TASK_LAST_STEP,
  tasksAt,
} from "./agentData";
import { GridPlaceholder } from "./GridPlaceholder";
import { PlaybackButton } from "./PlaybackButton";
import { MOUNT_AHEAD, SHOWCASE_GRID_HEIGHT, STAGE_FOOTER } from "./stage";
import { useInView } from "./useInView";
import { usePhone } from "./usePhone";
import { type StepLoop, useStepLoop } from "./useStepLoop";

type StageRef = RefObject<HTMLDivElement | null>;

/** Each stage fits the run's last frame, plus its 1px borders. */
const TASKS_STAGE = { base: 390 };
const NOTES_STAGE = { base: 474, md: 282, lg: 318 };

/** The stage and its footer hold their size before and after the demo mounts. */
function LazyDemo({
  Demo,
  stage,
}: {
  Demo: ComponentType<{ stageRef: StageRef }>;
  stage: DemoStageProps["height"];
}) {
  const [ref, inView] = useInView<HTMLDivElement>(MOUNT_AHEAD);
  return (
    <div className="min-w-0" ref={ref}>
      {inView ? (
        <Demo stageRef={ref} />
      ) : (
        <>
          <DemoStage height={stage}>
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
  return <LazyDemo Demo={TasksDemo} stage={TASKS_STAGE} />;
}

function TasksDemo({ stageRef }: { stageRef: StageRef }) {
  const loop = useStepLoop(stageRef, {
    firstStep: TASK_FIRST_STEP,
    lastStep: TASK_LAST_STEP,
    stepMs: 900,
  });
  const rows = useMemo(() => tasksAt(loop.step), [loop.step]);
  const phone = usePhone() ?? false;
  const columns = useMemo(() => makeTaskColumns({ phone }), [phone]);
  const gridRef = useRef<HTMLDivElement>(null);
  const height = useStageHeight(gridRef, SHOWCASE_GRID_HEIGHT);
  return (
    <>
      <DemoStage height={TASKS_STAGE}>
        <div className="h-full" ref={gridRef}>
          <PretableSurface
            ariaLabel="Agent tasks"
            columns={columns}
            getRowId={(row) => row.id}
            rows={rows}
            toolPanel={false}
            viewportHeight={height}
          />
        </div>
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
  return <LazyDemo Demo={NotesDemo} stage={NOTES_STAGE} />;
}

function NotesDemo({ stageRef }: { stageRef: StageRef }) {
  const loop = useStepLoop(stageRef, {
    firstStep: NOTE_FIRST_STEP,
    lastStep: NOTE_LAST_STEP,
    stepMs: 130,
  });
  const laidOut = useLaidOut();
  const step = laidOut ? loop.step : NOTE_BLANK_STEP;
  const rows = useMemo(() => notesAt(step), [step]);
  const columns = useMemo(() => makeNoteColumns(), []);
  const gridRef = useRef<HTMLDivElement>(null);
  const height = useStageHeight(gridRef, SHOWCASE_GRID_HEIGHT);
  return (
    <>
      <DemoStage height={NOTES_STAGE}>
        <div className="h-full" ref={gridRef}>
          <PretableSurface
            ariaLabel="Agent notes"
            columns={columns}
            getRowId={(row) => row.id}
            rows={rows}
            toolPanel={false}
            viewportHeight={height}
          />
        </div>
      </DemoStage>
      <LoopFooter
        caption="Scripted notes, word by word."
        loop={loop}
        subject="agent notes"
      />
    </>
  );
}
