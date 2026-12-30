import { enumChoice } from "../editors/enum-draft";
import { describe, expect, it, vi } from "vitest";

import {
  createColumnHelper as publicColumnHelper,
  createLocalRowModel as publicRowModel,
  createModelHistory,
  type PretableColumn,
} from "@pretable/core";
import { createBatchSession } from "../batch-edit/session";

import { createGridUiCore } from "@pretable-internal/grid-core";
import {
  createColumnHelper,
  createLocalRowModel,
} from "@pretable-internal/row-model";
import { resetDevWarnings } from "../dev-warn";

import { createCellEditController } from "../use-cell-edit-controller";

interface Row extends Record<string, unknown> {
  id: string;
  name: string;
}
const ROWS: Row[] = [{ id: "r1", name: "Ada" }];

function setup(
  columnOverrides: Partial<PretableColumn<Row>> = {},
  onCommit = vi.fn(),
  rows = ROWS,
) {
  const columns: PretableColumn<Row>[] = [
    { id: "name", editable: true, ...columnOverrides },
  ];
  let editing: {
    rowId: string;
    columnId: string;
    draft: unknown;
    status: string;
    error?: string;
  } | null = null;
  let sessionToken = 0;
  const grid = {
    getEditSessionToken: () => sessionToken,
    markChecking() {
      if (editing !== null) editing = { ...editing, status: "checking" };
    },
    beginEdit(
      addr: { readonly rowId: string; readonly columnId: string },
      edit?: {
        readonly draft?: unknown;
        readonly status?: "checking" | "editing";
        readonly seededFromTyping?: boolean;
      },
    ) {
      sessionToken += 1;
      editing = {
        ...addr,
        draft: edit?.draft,
        status: edit?.status ?? "editing",
      };
    },
    getSnapshot: () => ({ editing }),
    setEditDraft(draft: unknown) {
      if (editing !== null) editing = { ...editing, draft };
    },
    markEditing() {
      if (editing !== null) editing = { ...editing, status: "editing" };
    },
    markEditValidating() {
      if (editing !== null) editing = { ...editing, status: "validating" };
    },
    markEditSaving() {
      if (editing !== null) editing = { ...editing, status: "saving" };
    },
    markEditInvalid(error: string) {
      if (editing !== null) editing = { ...editing, status: "editing", error };
    },
    markEditError(error: string) {
      if (editing !== null) editing = { ...editing, status: "error", error };
    },
    commitEditSucceeded() {
      editing = null;
    },
    cancelEdit() {
      editing = null;
    },
    moveFocus: vi.fn(),
  };
  const controller = createCellEditController({
    grid,
    getColumns: () => columns,
    getRowById: (id) => rows.find((r) => r.id === id) ?? null,
    onCommit,
  });
  return { grid, controller, onCommit, columns };
}

describe("cell edit controller", () => {
  it("begins an edit immediately when editable === true", async () => {
    const { grid, controller } = setup();
    await controller.begin({ rowId: "r1", columnId: "name" });
    expect(grid.getSnapshot().editing).toMatchObject({
      rowId: "r1",
      status: "editing",
    });
  });

  it("forwards explicit typing provenance and defaults other begins to false", async () => {
    const { grid, controller } = setup();
    const beginEdit = vi.spyOn(grid, "beginEdit");

    await controller.begin({ rowId: "r1", columnId: "name" }, "x", {
      seededFromTyping: true,
    });
    expect(beginEdit).toHaveBeenLastCalledWith(
      { rowId: "r1", columnId: "name" },
      { draft: "x", status: "editing", seededFromTyping: true },
    );

    await controller.begin({ rowId: "r1", columnId: "name" });
    expect(beginEdit).toHaveBeenLastCalledWith(
      { rowId: "r1", columnId: "name" },
      { draft: "Ada", status: "editing", seededFromTyping: false },
    );
  });

  it("gates begin through 'checking' for async editable", async () => {
    let resolve!: (v: boolean) => void;
    const { grid, controller } = setup({
      editable: () => new Promise<boolean>((r) => (resolve = r)),
    });
    const p = controller.begin({ rowId: "r1", columnId: "name" });
    expect(grid.getSnapshot().editing?.status).toBe("checking");
    resolve(true);
    await p;
    expect(grid.getSnapshot().editing?.status).toBe("editing");
  });

  it("does not begin when async editable resolves false", async () => {
    const { grid, controller } = setup({
      editable: () => Promise.resolve(false),
    });
    await controller.begin({ rowId: "r1", columnId: "name" });
    expect(grid.getSnapshot().editing).toBeNull();
  });

  it("validate failure returns to editing with the message", async () => {
    const { grid, controller } = setup({ validate: () => "too short" });
    await controller.begin({ rowId: "r1", columnId: "name" });
    grid.setEditDraft("x");
    await controller.commit("down");
    expect(grid.getSnapshot().editing).toMatchObject({
      status: "editing",
      error: "too short",
    });
  });

  it("successful async commit calls onCommit then clears the edit", async () => {
    const onCommit = vi.fn().mockResolvedValue(undefined);
    const { grid, controller } = setup({}, onCommit);
    await controller.begin({ rowId: "r1", columnId: "name" });
    grid.setEditDraft("Ada L.");
    await controller.commit("down");
    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({
        rowId: "r1",
        columnId: "name",
        value: "Ada L.",
      }),
    );
    expect(grid.getSnapshot().editing).toBeNull();
  });

  it("commit rejection enters 'error'", async () => {
    const onCommit = vi.fn().mockRejectedValue(new Error("boom"));
    const { grid, controller } = setup({}, onCommit);
    await controller.begin({ rowId: "r1", columnId: "name" });
    await controller.commit("down");
    expect(grid.getSnapshot().editing).toMatchObject({
      status: "error",
      error: "boom",
    });
  });

  it("rejects a non-numeric draft for a number column via built-in parsing", async () => {
    const onCommit = vi.fn();
    const { grid, controller } = setup({ type: "number" }, onCommit);
    await controller.begin({ rowId: "r1", columnId: "name" });
    grid.setEditDraft("abc");
    await controller.commit("down");
    expect(grid.getSnapshot().editing).toMatchObject({
      status: "editing",
      error: "Not a number",
    });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("commits a parsed number (and null for empty) for number columns", async () => {
    const onCommit = vi.fn().mockResolvedValue(undefined);
    const { grid, controller } = setup({ type: "number" }, onCommit);
    await controller.begin({ rowId: "r1", columnId: "name" });
    grid.setEditDraft("42.5");
    await controller.commit("down");
    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({ value: 42.5 }),
    );
  });

  it("retains an untouched canonical null date without marking it invalid", async () => {
    const onCommit = vi.fn().mockResolvedValue(undefined);
    const nullRows = [{ id: "r1", name: null as unknown as string }];
    const { grid, controller } = setup({ type: "date" }, onCommit, nullRows);
    await controller.begin({ rowId: "r1", columnId: "name" });
    await controller.commit();

    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({ value: null }),
    );
    expect(grid.getSnapshot().editing).toBeNull();
  });

  it("drops a stale async-editable resolution after cancel (staleness guard)", async () => {
    let resolve!: (v: boolean) => void;
    const { grid, controller } = setup({
      editable: () => new Promise<boolean>((r) => (resolve = r)),
    });
    const p = controller.begin({ rowId: "r1", columnId: "name" });
    controller.cancel();
    expect(grid.getSnapshot().editing).toBeNull();
    resolve(true);
    await p;
    expect(grid.getSnapshot().editing).toBeNull(); // stale true did not re-open
  });

  it("requires the authorization returned by the exact begin before committing", async () => {
    const onCommit = vi.fn().mockResolvedValue(undefined);
    const { grid, controller } = setup({}, onCommit);
    const first = await controller.begin({ rowId: "r1", columnId: "name" });
    const replacement = await controller.begin(
      { rowId: "r1", columnId: "name" },
      "replacement",
    );
    if (first === null || replacement === null) {
      throw new Error("editable begins must return authorizations");
    }

    await controller.commit(undefined, first);
    expect(onCommit).not.toHaveBeenCalled();
    expect(grid.getSnapshot().editing).toMatchObject({ draft: "replacement" });

    await controller.commit(undefined, replacement);
    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({ value: "replacement" }),
    );
  });

  it("invalidates async editable without acting on the engine", async () => {
    let resolve!: (value: boolean) => void;
    const { grid, controller } = setup({
      editable: () => new Promise<boolean>((accept) => (resolve = accept)),
    });
    const markEditing = vi.spyOn(grid, "markEditing");
    const cancelEdit = vi.spyOn(grid, "cancelEdit");
    const pending = controller.begin({ rowId: "r1", columnId: "name" });

    controller.invalidate();
    expect(cancelEdit).not.toHaveBeenCalled();
    resolve(true);
    await pending;

    expect(markEditing).not.toHaveBeenCalled();
    expect(cancelEdit).not.toHaveBeenCalled();
  });

  it("invalidates validation before it can invoke onCommit", async () => {
    let resolveValidation!: (value: true) => void;
    const onCommit = vi.fn();
    const { grid, controller } = setup(
      {
        validate: () =>
          new Promise<true>((resolve) => (resolveValidation = resolve)),
      },
      onCommit,
    );
    const markEditSaving = vi.spyOn(grid, "markEditSaving");
    await controller.begin({ rowId: "r1", columnId: "name" });
    const pending = controller.commit();

    controller.invalidate();
    resolveValidation(true);
    await pending;

    expect(markEditSaving).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it.each(["resolve", "reject"] as const)(
    "invalidates an in-flight save before its %s can mutate edit state",
    async (outcome) => {
      let resolveSave!: () => void;
      let rejectSave!: (error: Error) => void;
      const save = new Promise<void>((resolve, reject) => {
        resolveSave = resolve;
        rejectSave = reject;
      });
      const onCommit = vi.fn(() => save);
      const { grid, controller } = setup({}, onCommit);
      const commitEditSucceeded = vi.spyOn(grid, "commitEditSucceeded");
      const markEditError = vi.spyOn(grid, "markEditError");
      await controller.begin({ rowId: "r1", columnId: "name" });
      const pending = controller.commit();
      expect(onCommit).toHaveBeenCalledOnce();

      controller.invalidate();
      if (outcome === "resolve") resolveSave();
      else rejectSave(new Error("stale save failed"));
      await pending;

      expect(commitEditSucceeded).not.toHaveBeenCalled();
      expect(markEditError).not.toHaveBeenCalled();
    },
  );
});

describe("controller lifecycle admission", () => {
  const addr = { rowId: "r1", columnId: "name" };
  it("rejects an early tokenless commit while permission is checking", async () => {
    let resolve!: (allowed: boolean) => void;
    const { controller, grid, onCommit } = setup({
      editable: () =>
        new Promise<boolean>((r) => {
          resolve = r;
        }),
    });
    const begin = controller.begin(addr);
    await controller.commit();
    expect(onCommit).not.toHaveBeenCalled();
    expect(grid.getSnapshot().editing?.status).toBe("checking");
    resolve(false);
    await begin;
    expect(grid.getSnapshot().editing).toBeNull();
  });
  it("blocks duplicate and parser-reentrant commits synchronously", async () => {
    let reentered = false;
    const parse = vi.fn(() => {
      expect(grid.getSnapshot().editing?.status).toBe("validating");
      if (!reentered) {
        reentered = true;
        void controller.commit();
      }
      return "parsed";
    });
    const { controller, grid, onCommit } = setup({ parseEditValue: parse });
    await controller.begin(addr);
    await Promise.all([controller.commit(), controller.commit()]);
    expect(parse).toHaveBeenCalledOnce();
    expect(onCommit).toHaveBeenCalledOnce();
  });
  it.each(["editable", "parseEditValue", "validate"] as const)(
    "contains %s exceptions and retains a recoverable draft",
    async (stage) => {
      const callback = vi
        .fn()
        .mockImplementationOnce(() => {
          throw new Error(stage);
        })
        .mockReturnValue(true);
      const { controller, grid, onCommit } = setup({ [stage]: callback });
      await expect(controller.begin(addr, "draft")).resolves.toBeDefined();
      if (stage !== "editable")
        await expect(controller.commit()).resolves.toBeUndefined();
      expect(grid.getSnapshot().editing).toMatchObject({
        status: "error",
        draft: "draft",
        error: stage,
      });
      await controller.commit();
      expect(grid.getSnapshot().editing).toBeNull();
      expect(onCommit).toHaveBeenCalledOnce();
    },
  );
  it("retries failed permission through checking before parsing", async () => {
    const editable = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(false);
    const { controller, grid, onCommit } = setup({ editable });
    await controller.begin(addr);
    const retry = controller.commit();
    expect(grid.getSnapshot().editing?.status).toBe("checking");
    await retry;
    expect(editable).toHaveBeenCalledTimes(2);
    expect(onCommit).not.toHaveBeenCalled();
    expect(grid.getSnapshot().editing).toBeNull();
  });
  it("retires the old session before a failed replacement begin", async () => {
    const { controller, grid, onCommit } = setup();
    await controller.begin(addr);
    await controller.begin({ ...addr, columnId: "missing" });
    await controller.commit();
    expect(grid.getSnapshot().editing).toBeNull();
    expect(onCommit).not.toHaveBeenCalled();
  });
  it("rejects same-address adapter replacement during parsing", async () => {
    const { controller, grid, onCommit } = setup({
      parseEditValue: () => {
        grid.beginEdit(addr, { draft: "replacement" });
        return "old";
      },
    });
    await controller.begin(addr);
    await controller.commit();
    expect(onCommit).not.toHaveBeenCalled();
    expect(grid.getSnapshot().editing?.draft).toBe("replacement");
  });
  it("retains the saving barrier after keep-open", async () => {
    const { controller, grid, onCommit } = setup(
      {},
      vi.fn().mockResolvedValue("keep-open"),
    );
    await controller.begin(addr);
    await controller.commit();
    await controller.commit();
    expect(grid.getSnapshot().editing?.status).toBe("saving");
    expect(onCommit).toHaveBeenCalledOnce();
  });
});

describe("controller callback boundaries", () => {
  const addr = { rowId: "r1", columnId: "name" };
  it.each(["value", "formatEditValue"] as const)(
    "diagnoses pre-session %s failure once and retires the old edit",
    async (stage) => {
      resetDevWarnings();
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const { controller, grid, columns } = setup();
      await controller.begin(addr);
      columns[0]![stage] = () => {
        throw new Error("consumer failed");
      };
      await expect(controller.begin(addr)).resolves.toBeNull();
      await expect(controller.begin(addr)).resolves.toBeNull();
      expect(grid.getSnapshot().editing).toBeNull();
      expect(warn).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining("consumer failed"),
      );
      warn.mockRestore();
    },
  );
  it.each(["getColumns", "getRowById", "value"] as const)(
    "contains active %s failures",
    async (stage) => {
      const base = setup();
      let fail = false;
      const controller = createCellEditController({
        grid: base.grid,
        getColumns: () => {
          if (fail && stage === "getColumns") throw new Error(stage);
          return [
            {
              id: "name",
              editable: true,
              value: () => {
                if (fail && stage === "value") throw new Error(stage);
                return "Ada";
              },
            },
          ];
        },
        getRowById: () => {
          if (fail && stage === "getRowById") throw new Error(stage);
          return ROWS[0]!;
        },
      });
      await controller.begin(addr);
      fail = true;
      await expect(controller.commit()).resolves.toBeUndefined();
      expect(base.grid.getSnapshot().editing).toMatchObject({
        status: "error",
        error: stage,
        draft: "Ada",
      });
      fail = false;
      await controller.commit();
      expect(base.grid.getSnapshot().editing).toBeNull();
    },
  );
  for (const stage of [
    "editable",
    "parseEditValue",
    "validate",
    "save",
  ] as const) {
    for (const retire of [
      "cancel",
      "invalidate",
      "begin",
      "adapter",
    ] as const) {
      it.each(["resolve", "reject"] as const)(
        `ignores stale ${stage} %s after ${retire}`,
        async (outcome) => {
          let resolve!: (value: true) => void;
          let reject!: (error: Error) => void;
          const deferred = new Promise<true>((yes, no) => {
            resolve = yes;
            reject = no;
          });
          const callback = vi
            .fn()
            .mockReturnValueOnce(deferred)
            .mockReturnValue(true);
          const save = stage === "save" ? callback : vi.fn();
          const { controller, grid } = setup(
            stage === "save" ? {} : { [stage]: callback },
            save,
          );
          let pending: Promise<unknown>;
          if (stage === "editable") pending = controller.begin(addr);
          else {
            await controller.begin(addr);
            pending = controller.commit();
          }
          if (retire === "begin") await controller.begin(addr, "replacement");
          else if (retire === "adapter")
            grid.beginEdit(addr, { draft: "replacement" });
          else controller[retire]();
          const before = grid.getSnapshot().editing;
          if (outcome === "resolve") resolve(true);
          else reject(new Error("stale"));
          await pending;
          expect(grid.getSnapshot().editing).toEqual(before);
          if (stage !== "save") expect(save).not.toHaveBeenCalled();
        },
      );
    }
  }
  it("does not overwrite an adapter replacement made by the begin formatter", async () => {
    const { controller, grid } = setup({
      formatEditValue: () => {
        grid.beginEdit(addr, { draft: "replacement" });
        return "stale seed";
      },
    });
    expect(await controller.begin(addr)).toBeNull();
    expect(grid.getSnapshot().editing?.draft).toBe("replacement");
  });
  it.each(["editable", "validate", "save"] as const)(
    "blocks synchronous %s callback reentry",
    async (stage) => {
      const callback = vi.fn(() => {
        void controller.commit();
        return true;
      });
      const save =
        stage === "save"
          ? vi.fn(() => {
              void controller.commit();
            })
          : vi.fn();
      const { controller } = setup(
        stage === "save" ? {} : { [stage]: callback },
        save,
      );
      await controller.begin(addr);
      await controller.commit();
      if (stage !== "save") expect(callback).toHaveBeenCalledOnce();
      expect(save).toHaveBeenCalledOnce();
    },
  );
  it("retains granted permission across validation and save retries", async () => {
    const editable = vi.fn().mockResolvedValue(true);
    const validate = vi
      .fn()
      .mockReturnValueOnce("invalid")
      .mockReturnValue(true);
    const save = vi
      .fn()
      .mockRejectedValueOnce(new Error("retry"))
      .mockResolvedValue(undefined);
    const { controller, grid } = setup({ editable, validate }, save);
    const authorization = await controller.begin(addr);
    if (!authorization) throw new Error("expected authorization");
    await controller.commit(undefined, authorization);
    expect(grid.getSnapshot().editing?.status).toBe("editing");
    await controller.commit(undefined, authorization);
    expect(grid.getSnapshot().editing?.status).toBe("error");
    await controller.commit(undefined, authorization);
    expect(grid.getSnapshot().editing).toBeNull();
    expect(editable).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledTimes(2);
  });
  it("protects the real indexed-core draft against parser reentry", async () => {
    const helper = createColumnHelper<Row>();
    const core = createGridUiCore({
      rowModel: createLocalRowModel({
        rows: ROWS,
        columns: [helper.accessor("name", { type: "text" })],
      }),
      columns: [{ id: "name", widthPx: 180 }],
    });
    core.observeRowModelRevision(0);
    const base = setup();
    const controller = createCellEditController({
      grid: {
        ...base.grid,
        beginEdit: (address, edit) =>
          core.beginEdit({
            ...address,
            columnId: "name",
            value: edit?.draft as never,
            status: edit?.status,
          }),
        getSnapshot: () => ({
          editing: core.getState().editing
            ? {
                ...core.getState().editing!,
                draft: core.getState().editing!.value,
              }
            : null,
        }),
        markEditValidating: () => core.setEditStatus("validating"),
        markEditSaving: () => core.setEditStatus("saving"),
      },
      getColumns: () => [
        {
          id: "name",
          editable: true,
          parseEditValue: (draft) => {
            core.setEditDraft("corrupted" as never);
            expect(core.getState().editing?.value).toBe("original");
            return draft;
          },
        },
      ],
      getRowById: () => ROWS[0]!,
      onCommit: () => "keep-open",
    });
    await controller.begin(addr, "original");
    await controller.commit();
    expect(core.getState().editing).toMatchObject({
      status: "saving",
      value: "original",
    });
  });
});

describe("async parser recovery", () => {
  const addr = { rowId: "r1", columnId: "name" };
  it("contains rejected parser results and retries with the resolved parsed value", async () => {
    let reject!: (error: Error) => void;
    const parse = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<string>((_, no) => {
            reject = no;
          }),
      )
      .mockResolvedValue("parsed retry");
    const validate = vi.fn().mockReturnValue(true);
    const { controller, grid, onCommit } = setup({
      parseEditValue: parse,
      validate,
    });
    await controller.begin(addr, "draft");
    const pending = controller.commit();
    const status = grid.getSnapshot().editing?.status;
    const validationCalls = validate.mock.calls.length;
    reject(new Error("parse failed"));
    await pending;
    expect(status).toBe("validating");
    expect(validationCalls).toBe(0);
    expect(grid.getSnapshot().editing).toMatchObject({
      status: "error",
      error: "parse failed",
      draft: "draft",
    });
    expect(onCommit).not.toHaveBeenCalled();
    await controller.commit();
    expect(validate).toHaveBeenCalledWith("parsed retry", expect.anything());
    expect(onCommit).toHaveBeenCalledWith(
      expect.objectContaining({ value: "parsed retry" }),
    );
    expect(grid.getSnapshot().editing).toBeNull();
  });
  it("retires saving before a failed replacement and permits a later successful begin", async () => {
    let finish!: () => void;
    const save = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      )
      .mockResolvedValue(undefined);
    const { controller, grid } = setup({}, save);
    await controller.begin(addr, "old");
    const pending = controller.commit();
    expect(grid.getSnapshot().editing?.status).toBe("saving");
    expect(await controller.begin({ ...addr, columnId: "missing" })).toBeNull();
    expect(grid.getSnapshot().editing).toBeNull();
    const authorization = await controller.begin(addr, "new");
    expect(authorization).not.toBeNull();
    finish();
    await pending;
    expect(grid.getSnapshot().editing).toMatchObject({
      draft: "new",
      status: "editing",
    });
    await controller.commit();
    expect(save).toHaveBeenLastCalledWith(
      expect.objectContaining({ value: "new" }),
    );
    expect(grid.getSnapshot().editing).toBeNull();
  });
});

it("hands a canonical enum choice string to a custom parser", async () => {
  const parseEditValue = vi.fn((value) => `parsed:${value}`);
  const { controller, grid, onCommit } = setup({
    type: "enum",
    options: [
      { value: "one", label: "Same" },
      { value: "two", label: "Same" },
    ],
    parseEditValue,
  });
  await controller.begin({ rowId: "r1", columnId: "name" });
  grid.setEditDraft(enumChoice("two"));
  await controller.commit();
  expect(parseEditValue).toHaveBeenCalledWith("two", expect.anything());
  expect(onCommit).toHaveBeenCalledWith(
    expect.objectContaining({ value: "parsed:two" }),
  );
});
it("rejects a canonical enum choice removed before commit", async () => {
  const { controller, grid, onCommit } = setup({
    type: "enum",
    options: [{ value: "one", label: "Same" }],
  });
  await controller.begin({ rowId: "r1", columnId: "name" });
  grid.setEditDraft(enumChoice("two"));
  await controller.commit();
  expect(onCommit).not.toHaveBeenCalled();
  expect(grid.getSnapshot().editing?.error).toBe("Pick an option");
});

describe("batch cell edit controller", () => {
  const addr = { rowId: "r1", columnId: "amount" };
  function batchFixture(
    fields: { amount?: number; note?: string | null } = { amount: 20 },
  ) {
    const row = { id: "r1", rush: true, name: "Ada", ...fields };
    const helper = publicColumnHelper<typeof row>();
    const schema = [
      helper.accessor("amount", { type: "number", editable: true }),
      helper.accessor("rush", { type: "boolean", editable: true }),
      helper.accessor("name", { type: "text", editable: true }),
      helper.accessor("note", { type: "text", editable: true }),
    ] as const;
    const model = publicRowModel({ rows: [row], columns: schema });
    const history = createModelHistory(model, {
      owner: "orders",
      policy: { generation: () => 0, authorize: () => true },
    });
    const columns = schema.map((c) => ({ ...c })) as PretableColumn<
      typeof row
    >[];
    const batch = createBatchSession({
      grant: {
        owner: "orders",
        generation: 0,
        coverage: "complete",
        columnIds: ["amount", "rush", "note"],
        rowLabel: () => "First order",
      },
      history,
      model,
      columns,
      getView: () => ({
        snapshot: model.getState().snapshot,
        hidden: (_, column) => (column === "rush" ? "column" : undefined),
      }),
      isCurrent: () => true,
    });
    const { grid, onCommit } = setup();
    const begin = vi.fn(history.begin);
    const onBatchStaged = vi.fn();
    const controller = createCellEditController({
      grid,
      getColumns: () => columns,
      getRowById: () => row,
      history: { ...history, begin, editError: () => "Single edit failed" },
      getBatch: () => batch,
      batchEditError: (reason) => "Batch " + reason,
      onBatchStaged,
      onCommit,
    });
    return {
      grid,
      controller,
      batch,
      columns,
      begin,
      history,
      onCommit,
      onBatchStaged,
    };
  }

  it("stages parsed values once without a history lease or a single edit callback", async () => {
    const { grid, controller, batch, columns, begin, onCommit, onBatchStaged } =
      batchFixture();
    const editable = vi.fn().mockResolvedValue(true);
    const validate = vi.fn().mockReturnValue(true);
    columns[0]!.editable = editable;
    columns[0]!.validate = validate;
    await controller.begin(addr, "55", { seededFromTyping: true });
    await Promise.all([controller.commit("right"), controller.commit()]);
    expect(begin).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(editable).toHaveBeenCalledOnce();
    expect(validate).toHaveBeenCalledOnce();
    expect(validate).toHaveBeenCalledWith(
      55,
      expect.objectContaining({
        row: expect.objectContaining({ amount: 55 }),
      }),
    );
    expect(batch.entries()).toMatchObject([{ original: 20, value: 55 }]);
    expect(grid.getSnapshot().editing).toBeNull();
    expect(grid.moveFocus).not.toHaveBeenCalled();
    expect(onBatchStaged).toHaveBeenCalledExactlyOnceWith(addr, "right");
  });

  it("ignores premature commits until the ticket has granted admission", async () => {
    const { controller, batch, onBatchStaged } = batchFixture();
    const opening = controller.begin(addr, "55");
    const early = controller.commit("left");
    await opening;
    await early;
    expect(batch.entries()).toHaveLength(0);
    await controller.commit("right");
    expect(onBatchStaged).toHaveBeenCalledExactlyOnceWith(addr, "right");
  });

  it("never reads or edits ungranted columns", async () => {
    const { grid, controller, columns, begin } = batchFixture();
    const read = vi.fn();
    columns[2]!.value = read;
    expect(await controller.begin({ ...addr, columnId: "name" })).toBeNull();
    expect(grid.getSnapshot().editing).toBeNull();
    expect(read).not.toHaveBeenCalled();
    expect(begin).not.toHaveBeenCalled();
  });

  it.each(["amount", "note"])(
    "navigates past an untouched absent %s without staging a change",
    async (columnId) => {
      const { grid, controller, batch, onBatchStaged } = batchFixture({});
      const cell = { ...addr, columnId };
      await controller.begin(cell);
      expect(grid.getSnapshot().editing?.draft).toBeUndefined();
      await controller.commit("right");
      expect(grid.getSnapshot().editing).toBeNull();
      expect(batch.entries()).toHaveLength(0);
      expect(onBatchStaged).toHaveBeenCalledExactlyOnceWith(cell, "right");
    },
  );

  it("keeps null text distinct from an explicit empty string", async () => {
    const { grid, controller, batch } = batchFixture({ note: null });
    const note = { ...addr, columnId: "note" };
    await controller.begin(note);
    expect(grid.getSnapshot().editing?.draft).toBeNull();
    await controller.commit("down");
    expect(grid.getSnapshot().editing).toBeNull();
    expect(batch.entries()).toHaveLength(0);
    await controller.begin(note, "", { seededFromTyping: true });
    await controller.commit();
    expect(batch.entries()).toMatchObject([
      { present: true, original: null, value: "" },
    ]);
  });

  it("stages intentional clears of absent fields, preserving them when reopened", async () => {
    const { controller, grid, batch } = batchFixture({});
    const note = { ...addr, columnId: "note" };
    await controller.begin(note, "", { seededFromTyping: true });
    await controller.commit();
    await controller.begin(addr);
    grid.setEditDraft("45");
    grid.setEditDraft("");
    await controller.commit();
    await controller.begin(note);
    expect(grid.getSnapshot().editing?.draft).toBe("");
    await controller.commit();
    expect(batch.entries()).toMatchObject([
      { columnId: "note", present: false, value: "" },
      { columnId: "amount", present: false, value: null },
    ]);
  });

  it("does not navigate from a stale ticket for an absent field", async () => {
    const { controller, batch, onBatchStaged, grid } = batchFixture({});
    await controller.begin({ ...addr, columnId: "note" });
    batch.capture("r1", "rush");
    await controller.commit("right");
    expect(grid.getSnapshot().editing).toBeNull();
    expect(onBatchStaged).not.toHaveBeenCalled();
    expect(batch.entries()).toHaveLength(0);
  });

  it.each(["parse", "validate", "error"])(
    "requires fresh hidden review after cancelling a %s failure",
    async (kind) => {
      const { controller, columns, batch, grid } = batchFixture();
      await controller.begin({ ...addr, columnId: "rush" }, false);
      await controller.commit();
      columns[0]!.validate = () => {
        if (kind === "error") throw new Error("private");
        return "Invalid amount";
      };
      batch.review();
      expect(batch.acknowledged).toBe(true);
      await controller.begin(addr, kind === "parse" ? "bad" : "-1");
      await controller.commit();
      expect(grid.getSnapshot().editing?.error).toBeTruthy();
      controller.cancel();
      expect(await batch.save()).toEqual({ status: "review" });
      expect(batch.entries()).toMatchObject([
        { columnId: "rush", value: false },
      ]);
    },
  );

  it("keeps invalid input, permits correction, and reopens a blank proposal", async () => {
    const { grid, controller, batch, columns, onBatchStaged } = batchFixture();
    const validate = vi
      .fn()
      .mockReturnValueOnce("Positive only")
      .mockReturnValue(true);
    columns[0]!.validate = validate;
    await controller.begin(addr, "bad");
    await controller.commit("left");
    expect(grid.getSnapshot().editing).toMatchObject({
      draft: "bad",
      status: "editing",
      error: "Batch invalid",
    });
    expect(validate).not.toHaveBeenCalled();
    grid.setEditDraft("-1");
    await controller.commit("left");
    expect(grid.getSnapshot().editing).toMatchObject({
      draft: "-1",
      error: "Positive only",
    });
    expect(onBatchStaged).not.toHaveBeenCalled();
    grid.setEditDraft("");
    await controller.commit("left");
    expect(onBatchStaged).toHaveBeenCalledExactlyOnceWith(addr, "left");
    await controller.begin(addr);
    expect(grid.getSnapshot().editing?.draft).toBeNull();
    controller.cancel();
    expect(batch.entries()).toMatchObject([{ value: null }]);
    await controller.begin(addr, "0", { seededFromTyping: true });
    expect(grid.getSnapshot().editing?.draft).toBe("0");
    await controller.commit("down");
    expect(onBatchStaged).toHaveBeenLastCalledWith(addr, "down");
    expect(batch.entries()).toMatchObject([{ value: 0 }]);
  });

  it("guards boolean activation with the exact authorization and reopens false", async () => {
    const { grid, controller, batch } = batchFixture();
    const toggle = { ...addr, columnId: "rush" };
    const first = await controller.begin(toggle, false);
    const second = await controller.begin(toggle, false);
    expect(first && second).toBeTruthy();
    await controller.commit(undefined, first!);
    expect(batch.entries()).toHaveLength(0);
    await controller.commit(undefined, second!);
    expect(batch.entries()).toMatchObject([{ value: false }]);
    await controller.begin(toggle);
    expect(grid.getSnapshot().editing?.draft).toBe(false);
  });

  it("retires pending permission when the batch is discarded", async () => {
    const { grid, controller, batch, columns } = batchFixture();
    let allow!: (ok: boolean) => void;
    columns[0]!.editable = () =>
      new Promise<boolean>((resolve) => (allow = resolve));
    const pending = controller.begin(addr);
    expect(grid.getSnapshot().editing?.status).toBe("checking");
    batch.discard();
    expect(grid.getSnapshot().editing).toBeNull();
    allow(true);
    expect(await pending).toBeNull();
  });

  it("cancels a superseded validation on raw input and accepts a new attempt", async () => {
    const { grid, controller, batch, columns, onBatchStaged } = batchFixture();
    let finish!: (ok: true) => void;
    const validate = vi
      .fn()
      .mockReturnValueOnce(new Promise<true>((resolve) => (finish = resolve)))
      .mockReturnValue(true);
    columns[0]!.validate = validate;
    await controller.begin(addr, "45");
    const pending = controller.commit("right");
    await vi.waitFor(() => expect(validate).toHaveBeenCalledOnce());
    expect(grid.getSnapshot().editing?.status).toBe("editing");
    grid.setEditDraft("abc");
    controller.reconcile();
    await pending;
    finish(true);
    expect(grid.getSnapshot().editing?.draft).toBe("abc");
    expect(batch.entries()).toHaveLength(0);
    expect(onBatchStaged).not.toHaveBeenCalled();
    grid.setEditDraft("50");
    controller.reconcile();
    await controller.commit();
    expect(batch.entries()).toMatchObject([{ value: 50 }]);
  });

  it("retires an old ticket when the adapter replaces an editor at the same address", async () => {
    const { grid, controller, batch, columns } = batchFixture();
    const validate = vi.fn(() => {
      grid.beginEdit(addr, { draft: "new" });
      controller.reconcile();
      return true as const;
    });
    columns[0]!.validate = validate;
    await controller.begin(addr, "45");
    await controller.commit();
    expect(validate).toHaveBeenCalledWith(
      45,
      expect.objectContaining({
        row: expect.objectContaining({ amount: 45 }),
      }),
    );
    expect(batch.entries()).toHaveLength(0);
    expect(grid.getSnapshot().editing?.draft).toBe("new");
  });

  it("refuses admission if the ticket is superseded after permission resolves", async () => {
    const { controller, grid, batch } = batchFixture();
    const opening = controller.begin(addr, "bad");
    const replacement = batch.capture("r1", "rush")!;
    expect(await opening).toBeNull();
    expect(grid.getSnapshot().editing).toBeNull();
    expect(await replacement.stage(false)).toBe(true);
  });

  it("drops a superseded invalid draft before parsing it", async () => {
    const { controller, grid, batch, onBatchStaged } = batchFixture();
    const invalid = vi.spyOn(grid, "markEditInvalid");
    await controller.begin(addr, "bad");
    const replacement = batch.capture("r1", "rush")!;
    await controller.commit("right");
    expect(invalid).not.toHaveBeenCalled();
    expect(grid.getSnapshot().editing).toBeNull();
    expect(onBatchStaged).not.toHaveBeenCalled();
    expect(await replacement.stage(false)).toBe(true);
  });

  it("closes a stale editor during reconciliation after a lock change", async () => {
    const { controller, grid, batch, columns } = batchFixture();
    await controller.begin(addr, "bad");
    columns[0]!.editable = false;
    batch.refresh();
    controller.reconcile();
    expect(grid.getSnapshot().editing).toBeNull();
    expect(batch.entries()).toHaveLength(0);
  });

  it("finishes staging once when a synchronous observer reconciles the released ticket", async () => {
    const { controller, grid, batch, onBatchStaged } = batchFixture();
    const cancelled = vi.spyOn(grid, "cancelEdit");
    const finished = vi.spyOn(grid, "commitEditSucceeded");
    batch.subscribe(controller.reconcile);
    await controller.begin(addr, "45");
    await controller.commit("right");
    expect(cancelled).not.toHaveBeenCalled();
    expect(finished).toHaveBeenCalledOnce();
    expect(onBatchStaged).toHaveBeenCalledExactlyOnceWith(addr, "right");
    expect(batch.entries()).toMatchObject([{ value: 45 }]);
  });

  it("cancels an editor that lost its captured version before commit", async () => {
    const { grid, controller, batch, onBatchStaged, onCommit } = batchFixture();
    await controller.begin(addr, "45");
    batch.capture("r1", "rush");
    await controller.commit("down");
    expect(onCommit).not.toHaveBeenCalled();
    expect(grid.getSnapshot().editing).toBeNull();
    expect(batch.entries()).toHaveLength(0);
    expect(onBatchStaged).not.toHaveBeenCalled();
  });

  it("abandons validation immediately on a shared history barrier", async () => {
    const { controller, grid, batch, history, columns, onBatchStaged } =
      batchFixture();
    const validate = vi.fn(() => new Promise<true>(() => {}));
    columns[0]!.validate = validate;
    await controller.begin(addr, "45");
    const pending = controller.commit("right");
    await vi.waitFor(() => expect(validate).toHaveBeenCalledOnce());
    history.barrier();
    await pending;
    expect(grid.getSnapshot().editing).toBeNull();
    expect(batch.entries()).toHaveLength(0);
    expect(onBatchStaged).not.toHaveBeenCalled();
  });

  it("localizes service failures and never logs private batch data", async () => {
    const { grid, controller, columns, batch } = batchFixture();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      columns[0]!.validate = () => {
        throw new Error("private reason");
      };
      await controller.begin(addr, "45");
      await controller.commit();
      expect(grid.getSnapshot().editing).toMatchObject({
        draft: "45",
        error: "Batch error",
      });
      vi.spyOn(batch, "capture").mockImplementationOnce(() => {
        throw new Error("private address");
      });
      expect(await controller.begin(addr)).toBeNull();
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
