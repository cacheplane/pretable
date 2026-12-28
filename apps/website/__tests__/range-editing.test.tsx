import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, test } from "vitest";
import Demo from "../content/examples/range-editing/demo";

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
    fireEvent.click(button("Apply to selection"));
    const field = await screen.findByRole("combobox", { name: "Status" });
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
