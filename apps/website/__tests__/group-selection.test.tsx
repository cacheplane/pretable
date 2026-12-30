import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import Demo from "../content/examples/group-selection/demo";

const button = (name: string) => screen.getByRole("button", { name });
const check = (name: string) => screen.getByRole("checkbox", { name });

test("checking closed West captures pending orders and preserves the Seattle exception", async () => {
  render(<Demo />);
  const grid = screen.getByRole("treegrid", {
    name: "Orders by region and city",
  });
  expect(grid.querySelector("[data-pretable-filter-funnel]")).toBeNull();
  expect(document.querySelector("[data-pretable-tool-rail]")).toBeNull();
  expect(screen.getByText("17 orders · $10,030")).toBeVisible();
  expect(within(grid).getByText("Checked")).toBeVisible();
  expect(button("Collapse East")).toBeVisible();
  expect(button("Collapse Boston")).toBeVisible();
  fireEvent.click(check("Check matching rows in West"));
  expect(button("Expand West")).toBeVisible();
  expect(
    await screen.findByText(/12 checked .*12 in closed groups$/),
  ).toBeVisible();
  expect(within(grid).getByText("12 of 12")).toBeVisible();
  expect(within(grid).getByText("$7,330")).toBeVisible();

  fireEvent.click(button("Expand West"));
  fireEvent.click(
    await screen.findByRole("button", { name: "Expand Seattle" }),
  );
  fireEvent.click(
    await within(grid).findByRole("checkbox", { name: "Uncheck row 0003" }),
  );
  expect(await within(grid).findByText("11 of 12")).toBeVisible();
  expect(within(grid).getByText("3 of 4")).toBeVisible();
  for (const name of [
    "Check matching rows in West",
    "Check matching rows in West, Seattle",
    "Check all matching",
  ]) {
    expect(check(name)).toHaveAttribute("aria-checked", "mixed");
  }
  fireEvent.click(button("All statuses"));
  expect(await within(grid).findByText("11 of 16")).toBeVisible();
  expect(within(grid).getByText("3 of 6")).toBeVisible();
  expect(screen.getByText("23 orders · $12,670")).toBeVisible();
  for (const id of ["0003", "0005", "0006"]) {
    expect(
      await within(grid).findByRole("checkbox", { name: "Check row " + id }),
    ).not.toBeChecked();
  }
});

test("selected CSV explains empty, filtered and collapsed checks without exporting a subset", async () => {
  render(<Demo />);
  fireEvent.click(button("Selected CSV"));
  expect(
    await screen.findByText("Check rows before exporting the selection.", {
      selector: "[data-pretable-checks-detail]",
    }),
  ).toBeVisible();
  fireEvent.click(check("Check matching rows in West"));
  await screen.findByText("12 of 12");
  fireEvent.click(button("Fulfilled"));
  expect(await screen.findByText("0 of 4")).toBeVisible();
  await screen.findByText("0020 Cove");
  await screen.findByText("12 checked · 0 matching · 12 filtered out");
  expect(check("Check all matching")).not.toBeChecked();
  fireEvent.click(button("Check all matching"));
  await screen.findByText(
    "18 checked · 6 matching · 12 filtered out · 5 in closed groups",
  );
  fireEvent.click(button("Selected CSV"));
  expect(
    await screen.findByText(
      /12 filtered out · 5 in closed groups\. Clear filters/,
      { selector: "[data-pretable-checks-detail]" },
    ),
  ).toBeVisible();
  fireEvent.click(button("Uncheck all matching"));
  expect(
    await screen.findByText("12 checked · 0 matching · 12 filtered out"),
  ).toBeVisible();
  fireEvent.click(button("Clear checks"));
  expect(await screen.findByText("0 checked · 0 matching")).toBeVisible();
});
