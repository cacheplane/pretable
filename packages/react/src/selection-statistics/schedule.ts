import type {
  createSelectionStatisticsCalculation,
  SelectionStatisticsResult,
} from "./calculate";

/** One queued task per job. Both range preparation and reads share the budget. */
export function scheduleSelectionStatistics(
  calculation: Pick<
    ReturnType<typeof createSelectionStatisticsCalculation>,
    "step" | "cancel"
  >,
  isCurrent: () => boolean,
  publish: (result: SelectionStatisticsResult) => void,
) {
  let stopped = false;
  let channel: MessageChannel | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    if (stopped) return;
    stopped = true;
    calculation.cancel();
    clearTimeout(timer);
    channel?.port1.close();
    channel?.port2.close();
  }
  function run() {
    if (stopped || !isCurrent()) return cancel();
    const deadline = performance.now() + 2;
    for (let i = 0; i < 128; i++) {
      const result = calculation.step(64);
      if (result) {
        if (!stopped && isCurrent()) publish(result);
        return cancel();
      }
      if (performance.now() >= deadline) break;
    }
    // Yield to input and paint even when a calculation takes thousands of
    // turns. MessageChannel avoids the browser's nested timeout clamp.
    if (typeof MessageChannel === "undefined") {
      timer = setTimeout(run, 0);
    } else {
      channel ??= new MessageChannel();
      channel.port1.onmessage = run;
      channel.port2.postMessage(null);
    }
  }
  timer = setTimeout(run, 0);
  return cancel;
}
