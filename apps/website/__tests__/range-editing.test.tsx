import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, test } from "vitest";
import Demo from "../content/examples/range-editing/demo";
import FillDemo from "../content/examples/fill-down/demo";

test("one edit moves three orders out of Pending and one Undo restores the range", async () => {
  render(<Demo />);
  const grid = screen.getByRole("grid", { name: "Orders" });
  const button = (name: string) => screen.getByRole("button", { name });
  const action = button("Apply to selection");

  async function report(count: number, sum: string) {
    await waitFor(() => {
      expect(within(grid).getAllByText("Pending")).toHaveLength(count);
      const selected = grid.querySelectorAll(
        '[role="gridcell"][aria-selected="true"]',
      );
      expect(
        Array.from(selected, (cell) =>
          cell
            .closest("[data-pretable-row]")
            ?.getAttribute("data-pretable-row-id"),
        ),
      ).toEqual(count === 5 ? ["0002", "0003", "0004"] : []);
      expect(
        grid.querySelector(
          '[data-pretable-row-id="0005"] [data-pretable-column-id="amount"]',
        )?.textContent,
      ).toBe("");
      for (const [scope, rows, amount] of [
        ["Matching rows", count, sum],
        ["All rows", 5, "$160"],
      ] as const) {
        const table = screen.getByRole("table", { name: scope });
        expect(
          table.querySelector('[data-pretable-summary-column="id"]')
            ?.textContent,
        ).toBe(String(rows));
        expect(
          table.querySelector('[data-pretable-summary-column="amount"]')
            ?.textContent,
        ).toBe(amount);
      }
    });
  }

  async function chooseReady() {
    fireEvent.click(action);
    const dialog = screen.getByRole("dialog", { name: "Apply to selection" });
    expect(dialog).toHaveAccessibleDescription(
      "3 Status cells · Orders 0002–0004",
    );
    const field = await within(dialog).findByRole("combobox", {
      name: "Status",
    });
    expect(field).toHaveValue("Pending");
    expect(button("Apply")).toBeDisabled();
    fireEvent.change(field, { target: { value: "Ready" } });
    expect(field).toHaveAccessibleDescription(
      "These 3 orders will leave this view. You can undo the change.",
    );
  }

  await report(5, "$160");
  await chooseReady();
  fireEvent.click(button("Cancel"));
  await report(5, "$160");
  expect(button("Undo")).toHaveAttribute("aria-disabled", "true");

  await chooseReady();
  fireEvent.click(button("Apply"));
  await report(2, "$100");
  expect(
    grid.querySelector(
      '[data-pretable-row-id="0005"] [data-pretable-column-id="status"]',
    ),
  ).toHaveFocus();
  expect(action).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(button("Undo edit"));
  await report(5, "$160");
  expect(action).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(button("Redo edit"));
  await report(2, "$100");
});

test("a locked order blocks the entire range until Reset starts a fresh example", async () => {
  render(<Demo />);
  const lock = screen.getByRole("checkbox", { name: "Lock 0003" });
  const button = (name: string) => screen.getByRole("button", { name });
  const submit = async () => {
    const action = button("Apply to selection");
    await waitFor(() =>
      expect(action).toHaveAttribute("aria-disabled", "false"),
    );
    fireEvent.click(action);
    const dialog = screen.getByRole("dialog", { name: "Apply to selection" });
    const field = await within(dialog).findByRole("combobox", {
      name: "Status",
    });
    fireEvent.change(field, { target: { value: "Ready" } });
    fireEvent.click(button("Apply"));
  };

  fireEvent.click(lock);
  await submit();
  const close = await screen.findByRole("button", { name: "Close" });
  expect(close).toHaveFocus();
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Order 0003 is locked. No orders changed.",
  );
  fireEvent.click(close);
  expect(button("Undo")).toHaveAttribute("aria-disabled", "true");
  expect(screen.getByText("5 of 5 orders")).toBeVisible();
  expect(screen.getAllByText("$160")).toHaveLength(2);

  fireEvent.click(button("Reset"));
  expect(lock).not.toBeChecked();
  await submit();
  await screen.findByText("2 of 5 orders");
  expect(button("Undo edit")).toHaveAttribute("aria-disabled", "false");
  fireEvent.click(button("Reset"));
  expect(screen.getByText("5 of 5 orders")).toBeVisible();
  expect(button("Undo")).toHaveAttribute("aria-disabled", "true");
  expect(button("Apply to selection")).toHaveAttribute(
    "aria-disabled",
    "false",
  );
});

function openPriorities() {
  render(<FillDemo />);
  const button = (name: string) => screen.getByRole("button", { name });
  const priorities = () =>
    Array.from(
      screen
        .getByRole("grid")
        .querySelectorAll(
          '[role="gridcell"][data-pretable-column-id="priority"]',
        ),
      (cell) => cell.textContent,
    );
  async function review() {
    fireEvent.click(button("Fill Down"));
    return screen.findByRole("button", { name: "Fill 2 cells" });
  }
  return { button, priorities, review };
}

const original = ["Normal", "High", "Normal", "High", "Low"];

test("Fill Down previews all destinations and Undo restores only the changed priorities", async () => {
  const { button, priorities, review } = openPriorities();
  expect(priorities()).toEqual(original);
  const confirm = await review();
  const dialog = screen.getByRole("dialog", { name: "Fill Down" });
  expect(
    within(dialog).getByRole("region", { name: /Source · Order 0002/ }),
  ).toHaveTextContent("High");
  const items = within(dialog).getAllByRole("listitem");
  expect(items[0]).toHaveTextContent(/Order 0003.*Normal.*High/);
  expect(items[1]).toHaveTextContent(/Order 0004.*Already matches/);
  expect(items[2]).toHaveTextContent(/Order 0005.*Low.*High/);
  expect(priorities()).toEqual(original);
  fireEvent.click(confirm);
  await screen.findByText("Filled 2 Priority cells. 1 already matched.");
  const filled = ["Normal", "High", "High", "High", "High"];
  expect(priorities()).toEqual(filled);
  fireEvent.click(button("Undo edit"));
  await waitFor(() => expect(priorities()).toEqual(original));
  fireEvent.click(button("Redo edit"));
  await waitFor(() => expect(priorities()).toEqual(filled));
  fireEvent.click(button("Reset"));
  expect(priorities()).toEqual(original);
  expect(button("Undo")).toHaveAttribute("aria-disabled", "true");
});

test("a locked match blocks the fill and a changed source needs a second decision", async () => {
  const { button, priorities, review } = openPriorities();
  fireEvent.click(button("Locked match"));
  fireEvent.click(await review());
  const close = await screen.findByRole("button", { name: "Close" });
  expect(screen.getByRole("dialog")).toHaveTextContent("Order 0004 is locked.");
  fireEvent.click(close);
  expect(priorities()).toEqual(original);
  fireEvent.click(button("Source changes"));
  fireEvent.click(await review());
  const again = await screen.findByRole("button", { name: "Review again" });
  expect(button("Close")).toHaveFocus();
  expect(screen.getByRole("dialog")).not.toHaveTextContent("High");
  fireEvent.click(again);
  const confirm = await screen.findByRole("button", { name: "Fill 2 cells" });
  expect(
    screen.getByRole("region", { name: /Source · Order 0002/ }),
  ).toHaveTextContent("Normal");
  const changed = ["Normal", "Normal", "Normal", "High", "Low"];
  expect(priorities()).toEqual(changed);
  fireEvent.click(confirm);
  await waitFor(() => expect(priorities()).toEqual(Array(5).fill("Normal")));
  fireEvent.click(button("Undo edit"));
  await waitFor(() => expect(priorities()).toEqual(changed));
});

test("a full range previews fifteen destinations, while blank and matching ranges offer only Close", async () => {
  const { button } = openPriorities();
  fireEvent.click(button("16 cells"));
  fireEvent.click(button("Fill Down"));
  const list = await screen.findByRole("list", { name: "15 destinations" });
  expect(within(list).getAllByRole("listitem").at(-1)).toHaveTextContent(
    "Order 0017",
  );
  fireEvent.click(button("Cancel"));
  for (const [scenario, reason] of [
    ["Blank source", "The top cell is empty."],
    ["All match", "All 3 cells already match."],
  ] as const) {
    fireEvent.click(button(scenario));
    fireEvent.click(button("Fill Down"));
    const close = await screen.findByRole("button", { name: "Close" });
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(reason);
    expect(within(dialog).getAllByRole("button")).toEqual([close]);
    fireEvent.click(close);
    expect(button("Undo")).toHaveAttribute("aria-disabled", "true");
  }
});

test("Try dragging focuses one source and offers the same review by keyboard", async () => {
  const { button, review } = openPriorities();
  fireEvent.click(button("Try dragging"));
  const grid = screen.getByRole("grid", { name: "Order priorities" });
  expect(grid).toHaveAttribute("aria-rowcount", "19");
  const source = within(grid).getByRole("gridcell", { selected: true });
  expect(source.closest("[data-pretable-row]")).toHaveAttribute(
    "data-pretable-row-id",
    "0002",
  );
  expect(source).toHaveTextContent("High");
  expect(source).toHaveFocus();
  expect(button("Fill Down")).toHaveAttribute("aria-disabled", "true");
  for (let i = 0; i < 3; i++)
    fireEvent.keyDown(grid, { key: "ArrowDown", shiftKey: true });
  await review();
  const list = screen.getByRole("list", { name: "3 destinations" });
  expect(within(list).getAllByRole("listitem").at(-1)).toHaveTextContent(
    "Order 0005",
  );
  fireEvent.click(button("Cancel"));
  expect(
    within(grid).getAllByRole("gridcell", { selected: true }),
  ).toHaveLength(4);
  expect(button("Undo")).toHaveAttribute("aria-disabled", "true");
});
