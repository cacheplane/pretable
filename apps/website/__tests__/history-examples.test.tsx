import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import ModelDemo from "../content/examples/history-paste/demo";
import RowsDemo from "../content/examples/history-conflict/demo";

test("the sample paste undoes and redoes all four cells together", async () => {
  render(<ModelDemo />);
  const grid = within(screen.getByRole("grid"));
  const first = grid.getByText("Oakland");
  fireEvent.click(first);
  const sample = screen.getByRole<HTMLTextAreaElement>("textbox", {
    name: "Two stops to paste",
  });
  fireEvent.paste(first, { clipboardData: { getData: () => sample.value } });
  const undo = await screen.findByRole("button", {
    name: "Undo paste (4 cells)",
  });
  for (const value of ["Berkeley", "16", "Alameda", "23"])
    expect(grid.getByText(value)).toBeInTheDocument();
  fireEvent.click(undo);
  await grid.findByText("Oakland");
  for (const value of ["12", "Richmond", "8"])
    expect(grid.getByText(value)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Redo paste (4 cells)" }));
  await grid.findByText("Berkeley");
  expect(grid.getByText("23")).toBeInTheDocument();
});

test("a dispatch change blocks undo and clearing history keeps the new driver", async () => {
  render(<RowsDemo />);
  const grid = within(screen.getByRole("grid"));
  fireEvent.doubleClick(grid.getByText("Maya"));
  const editor = await grid.findByRole("textbox");
  fireEvent.change(editor, { target: { value: "Sam" } });
  fireEvent.keyDown(editor, { key: "Enter" });
  await grid.findByText("Sam");
  fireEvent.click(screen.getByRole("button", { name: "Assign Jo to Route A" }));
  await grid.findByText("Jo");
  fireEvent.click(screen.getByRole("button", { name: "Undo edit" }));
  const clear = await screen.findByRole("button", { name: "Clear history" });
  expect(grid.getByText("Jo")).toBeInTheDocument();
  fireEvent.click(clear);
  expect(screen.getByRole("button", { name: "Undo" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  expect(grid.getByText("Jo")).toBeInTheDocument();
});
