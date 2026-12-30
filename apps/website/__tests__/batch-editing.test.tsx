import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, test } from "vitest";
import Demo from "../content/examples/batch-editing/demo";

const button = (name: string) => screen.getByRole("button", { name });

async function start() {
  render(<Demo />);
  const grid = screen.getByRole("grid", { name: "Orders" });

  async function stage(id: string, column: string, value: string) {
    const cell = grid.querySelector(
      `[data-pretable-row-id="${id}"] [data-pretable-column-id="${column}"]`,
    )!;
    fireEvent.doubleClick(cell);
    const editor = await within(grid).findByRole(
      column === "amount" ? "textbox" : "combobox",
    );
    fireEvent.change(editor, { target: { value } });
    fireEvent.keyDown(editor, { key: "Enter" });
    await waitFor(() => expect(editor).not.toBeInTheDocument());
  }

  async function report(count: number, matching: string, all: string) {
    // The row count can render before the engine publishes both summaries.
    await waitFor(() => {
      expect(screen.getByText(`${count} of 5 orders`)).toBeVisible();
      expect(grid.querySelectorAll("[data-pretable-row-id]")).toHaveLength(
        count,
      );
      for (const [name, amount] of [
        [/Matching orders/, matching],
        [/All orders/, all],
      ] as const) {
        expect(
          screen
            .getByRole("table", { name })
            .querySelector('[data-pretable-summary-column="amount"]'),
        ).toHaveTextContent(amount);
      }
    });
  }

  await report(5, "$160", "$160");
  fireEvent.click(button("Batch edit"));
  return { grid, stage, report };
}

test("five orders stay in the saved report through review, then one Undo restores every field", async () => {
  const { grid, stage, report } = await start();
  await report(5, "$160", "$160");
  await stage("0002", "status", "Ready");
  await stage("0003", "amount", "55");
  await stage("0005", "priority", "High");
  fireEvent.click(button("Review 3 changes"));
  const changes = screen.getAllByRole("listitem");
  expect(changes).toHaveLength(3);
  expect(changes[0]).toHaveTextContent(/0002.*Status.*Pending.*Ready/);
  expect(changes[1]).toHaveTextContent(/0003.*Amount.*\$20.*\$55/);
  expect(changes[2]).toHaveTextContent(/0005.*Priority.*Normal.*High/);
  await report(5, "$160", "$160");
  fireEvent.click(button("Save 3 changes"));
  await report(4, "$175", "$195");
  fireEvent.click(button("Undo 3 changes"));
  await report(5, "$160", "$160");
  expect(within(grid).getAllByText("Pending")).toHaveLength(5);
  expect(within(grid).getAllByText("High")).toHaveLength(1);
  fireEvent.click(button("Redo 3 changes"));
  await report(4, "$175", "$195");
  expect(within(grid).getAllByText("High")).toHaveLength(2);
});

test("discarding a conflict preserves the incoming saved amount", async () => {
  const { stage, report } = await start();
  await stage("0003", "amount", "55");
  fireEvent.click(button("Review 1 change"));
  fireEvent.click(button("Simulate update to 0003"));
  expect(await screen.findByText(/Saved now · \$32/)).toBeVisible();
  fireEvent.click(button("Discard"));
  expect(button("Keep editing")).toHaveFocus();
  fireEvent.click(button("Discard changes"));
  await report(5, "$172", "$172");
  expect(button("Undo")).toHaveAttribute("aria-disabled", "true");
});

test("an invalid amount cannot be filtered out or updated before Escape", async () => {
  const { grid, report } = await start();
  const filter = screen.getByRole("combobox", { name: "Order filter" });
  const update = button("Simulate update to 0003");
  fireEvent.doubleClick(
    grid.querySelector(
      '[data-pretable-row-id="0003"] [data-pretable-column-id="amount"]',
    )!,
  );
  const editor = await within(grid).findByRole("textbox");
  fireEvent.change(editor, { target: { value: "-1" } });
  fireEvent.keyDown(editor, { key: "Enter" });
  await waitFor(() => expect(editor).toHaveAttribute("aria-invalid", "true"));

  fireEvent.change(filter, { target: { value: "priority" } });
  fireEvent.click(update);
  expect(filter).toHaveValue("status");
  expect(filter).toBeDisabled();
  expect(update).toBeDisabled();
  expect(editor).toHaveValue("-1");
  await report(5, "$160", "$160");

  fireEvent.keyDown(editor, { key: "Escape" });
  await waitFor(() => expect(filter).toBeEnabled());
  expect(update).toBeEnabled();
  fireEvent.change(filter, { target: { value: "priority" } });
  await report(3, "$120", "$160");
});
