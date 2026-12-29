import {
  createColumnHelper,
  createLocalRowModel,
  createModelHistory,
  type PretableRowId,
} from "@pretable/core";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { StrictMode, useLayoutEffect, useRef, useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { useHistory } from "../history/use-history";
import { defaultMessages } from "../messages";
import type { Address, Cells } from "../range-edit/bookmark";
import { useRangeEdit } from "../range-edit/use-range-edit";
import type { PretableColumn } from "../types";

afterEach(cleanup);

type Row = { id: PretableRowId; name: string };
const rows: Row[] = [
  { id: 1, name: "A" },
  { id: "1", name: "B" },
  { id: 2, name: "C" },
];
const column = createColumnHelper<Row>().accessor("name", {
  type: "text",
  editable: true,
});
const displayed = [column] as unknown as PretableColumn<Row>[];
const start = { rowId: 1, columnId: "name" };
const end = { ...start, rowId: "1" };
const single: Cells = { anchor: start, ranges: [{ start, end: start }] };
const expected: Cells = { anchor: start, ranges: [{ start, end }] };
const allowed = () => true;
const noop = () => {};

type Response =
  | "uncontrolled"
  | "accept"
  | "refuse"
  | "transform"
  | "revoke"
  | "move"
  | "moveInLayout";
function mount(response: Response) {
  const model = createLocalRowModel({ rows, columns: [column] as const });
  let epoch = 1;
  const history = createModelHistory(model, {
    owner: "test",
    policy: { generation: () => epoch, authorize: allowed },
  });
  const publish = vi.fn();
  const announce = vi.fn();
  const render = renderHook(
    () => {
      const [selected, select] = useState(single);
      const [current, focus] = useState<Address>(start);
      const [generation, grant] = useState(1);
      const liveFocus = useRef<Address>(start);
      useLayoutEffect(() => {
        liveFocus.current =
          response === "moveInLayout" && selected !== single ? end : current;
      }, [current, selected]);
      const { snapshot: status, actions } = useHistory(
        history,
        defaultMessages,
        announce,
        noop,
        allowed,
      );
      const range = useRangeEdit<Row>({
        model,
        history,
        status,
        actions,
        displayed,
        rows,
        snapshot: model.getState().snapshot,
        grant: {
          generation,
          columnIds: ["name"],
          coverage: "complete",
          fillDown: true,
          fillHandle: true,
        },
        completeLocalTable: true,
        ready: true,
        composing: false,
        publishingRows: false,
        selected,
        controlled: response !== "uncontrolled",
        current,
        readSelection: () => selected,
        isCurrent: allowed,
        revealHandleSource: noop,
        isHandleFocusCurrent: () => liveFocus.current === current,
        publish(next) {
          publish(next);
          if (response === "refuse") return;
          if (response === "revoke") grant(2);
          if (response === "move") focus(end);
          select(response === "transform" ? { ...next, anchor: end } : next);
        },
        returnFocus: noop,
        announce,
        label: defaultMessages.rangeEditLabel,
        fillLabel: defaultMessages.fillDownLabel,
        formatHistory: defaultMessages.historyAnnouncement,
        track: () => noop,
      });
      return { range, select, focus };
    },
    { wrapper: StrictMode },
  );
  const begin = () => render.result.current.range.beginFillHandle()!;
  return {
    ...render,
    begin,
    history,
    publish,
    announce,
    revoke: () => epoch++,
  };
}

test.each(["uncontrolled", "accept"] as const)(
  "opens a single ordinary review after exact %s selection",
  async (response) => {
    const { result, history, begin, publish, rerender } = mount(response);
    expect(result.current.range.handleSource).toEqual({
      ...start,
      rank: 0,
      excludeLast: true,
    });
    const gesture = begin();
    rerender();
    expect(gesture.isCurrent()).toBe(true);
    expect(history.getSnapshot().pending).toBeUndefined();
    act(() => {
      expect(gesture.drop("1")).toBe(true);
    });
    expect(publish).toHaveBeenCalledExactlyOnceWith(expected);
    expect(gesture.drop("1")).toBe(false);
    await waitFor(() =>
      expect(result.current.range.dialog?.review?.fillDown?.changed).toBe(1),
    );
    expect(result.current.range.handleSource).toBeUndefined();
    expect(history.getSnapshot().undoCount).toBe(0);
    act(() => result.current.range.cancel());
    expect(result.current.range.dialog).toBeUndefined();
    expect(publish).toHaveBeenCalledTimes(1);
  },
);

test.each(["refuse", "transform", "revoke", "move"] as const)(
  "discards %s without a delayed or compensating request",
  (response) => {
    const { result, history, begin, publish, announce } = mount(response);
    act(() => {
      begin().drop("1");
    });
    expect(publish).toHaveBeenCalledExactlyOnceWith(expected);
    if (response === "refuse" || response === "transform")
      expect(announce).toHaveBeenCalledWith(
        "Select the range and choose Fill Down.",
      );
    else
      expect(announce).not.toHaveBeenCalledWith(
        "Select the range and choose Fill Down.",
      );
    act(() => {
      result.current.select(expected);
      result.current.focus(start);
    });
    expect(result.current.range.dialog).toBeUndefined();
    expect(publish).toHaveBeenCalledTimes(1);
    expect(history.getSnapshot().pending).toBeUndefined();
  },
);

test("retires captures on invalidation, cancellation or unmount before publishing", () => {
  const { result, begin, publish, revoke, unmount } = mount("accept");
  const stale = begin();
  act(() => result.current.focus(end));
  act(() => result.current.focus(start));
  expect(stale.drop("1")).toBe(false);
  const cancelled = begin();
  cancelled.cancel();
  expect(cancelled.drop("1")).toBe(false);
  const unauthorized = begin();
  revoke();
  expect(unauthorized.drop("1")).toBe(false);
  const removed = begin();
  unmount();
  expect(removed.drop("1")).toBe(false);
  expect(publish).not.toHaveBeenCalled();
});

test("rechecks the actual drop range against Fill Down exclusions", () => {
  const { begin, publish } = mount("accept");
  for (const rowId of [1, 42, 2]) expect(begin().drop(rowId)).toBe(false);
  expect(publish).not.toHaveBeenCalled();
});

test("rejects a controlled focus move applied in layout before the rendered cursor catches up", () => {
  const { begin, result, history, publish } = mount("moveInLayout");
  act(() => {
    begin().drop("1");
  });
  expect(publish).toHaveBeenCalledExactlyOnceWith(expected);
  expect(history.getSnapshot().pending).toBeUndefined();
  expect(result.current.range.dialog).toBeUndefined();
});
