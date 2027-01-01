import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, test } from "vitest";
import Demo from "../content/examples/row-eligibility/demo";

const button = (name: string) => screen.getByRole("button", { name });
const check = (name: string) => screen.getByRole("checkbox", { name });

async function expectMatchingOrdersTotal(amount: string) {
  // Eligibility can render before the engine publishes the matching total.
  await waitFor(() => {
    expect(
      screen.getByRole("table", { name: "Matching orders" }),
    ).toHaveTextContent(amount);
  });
}

async function openOrders() {
  render(<Demo />);
  const grid = within(screen.getByRole("treegrid"));
  await grid.findByText(/10 of 10 eligible .*2 on hold/);
  expect(screen.getByText("12 pending")).toBeVisible();
  expect(grid.getByText("$7,330")).toBeVisible();
  await expectMatchingOrdersTotal("$7,330");
  return grid;
}

test("checking closed West skips holds and keeps every amount in the report", async () => {
  const grid = await openOrders();
  expect(check("Check row 0002")).toBeDisabled();
  expect(check("Check row 0002")).toHaveAccessibleDescription("On hold");
  expect(grid.getByText("Cascade")).toBeVisible();
  expect(grid.getByText("$860")).toBeVisible();
  fireEvent.click(button("Clear checks"));
  fireEvent.click(button("Collapse West"));
  await grid.findByText(/^0 of 10 eligible/);
  fireEvent.click(check("Check eligible rows in West"));
  expect(button("Expand West")).toBeVisible();
  expect(
    await screen.findByText("10 checked · 10 in closed groups"),
  ).toBeVisible();
  expect(grid.getByText("$7,330")).toBeVisible();

  fireEvent.click(button("Expand West"));
  fireEvent.click(
    await grid.findByRole("checkbox", { name: "Uncheck row 0003" }),
  );
  expect(await grid.findByText(/2 of 3 eligible/)).toBeVisible();
  expect(grid.getByText(/9 of 10 eligible/)).toBeVisible();
  for (const name of [
    "Check all eligible",
    "Check eligible rows in West",
    "Check eligible rows in West, Seattle",
  ]) {
    expect(check(name)).toHaveAttribute("aria-checked", "mixed");
  }
});

test("On hold has two readable matches and no eligible orders, but hidden checks can be cleared", async () => {
  const grid = await openOrders();
  fireEvent.click(button("On hold"));
  expect(await screen.findByText("10 checked · 10 filtered out")).toBeVisible();
  expect(screen.getByText("2 pending")).toBeVisible();
  expect(grid.getByText("$1,300")).toBeVisible();
  await expectMatchingOrdersTotal("$1,300");
  expect(
    screen.getByText("No eligible orders", {
      selector: "[data-pretable-checks-detail]",
    }),
  ).toBeVisible();
  expect(check("Check all eligible")).toBeDisabled();
  expect(check("Check all eligible")).not.toBeChecked();
  expect(button("Check all eligible")).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(button("Selected CSV"));
  expect(
    await screen.findByText(/10 filtered out .*Clear filters/, {
      selector: "[data-pretable-checks-detail]",
    }),
  ).toBeVisible();
  fireEvent.click(button("Clear checks"));
  await screen.findByText("0 checked");
  fireEvent.click(button("All pending"));
  expect(await grid.findByText(/^0 of 10 eligible/)).toBeVisible();
});

test("a saved hold removes Meridian's check and releasing it leaves West mixed", async () => {
  const grid = await openOrders();
  fireEvent.click(button("On hold"));
  await screen.findByText("10 checked · 10 filtered out");
  fireEvent.click(button("All pending"));
  await grid.findByText(/10 of 10 eligible/);
  fireEvent.click(button("Put on hold for 0003 Meridian"));
  expect(await grid.findByText(/9 of 9 eligible .*3 on hold/)).toBeVisible();
  expect(check("Check row 0003")).toBeDisabled();
  expect(check("Uncheck all eligible")).toBeChecked();
  fireEvent.click(button("Release hold for 0003 Meridian"));
  expect(await grid.findByText(/9 of 10 eligible .*2 on hold/)).toBeVisible();
  expect(check("Check row 0003")).toBeEnabled();
  expect(check("Check row 0003")).not.toBeChecked();
  expect(check("Check all eligible")).toHaveAttribute("aria-checked", "mixed");
  expect(grid.getByText("$7,330")).toBeVisible();
});
