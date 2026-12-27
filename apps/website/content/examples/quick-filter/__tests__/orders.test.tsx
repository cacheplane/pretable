import { PretableSurface } from "@pretable/react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { columnsForWidth, orders } from "../orders";

it("matches a real $0 and keeps its sum distinct from an empty amount", async () => {
  const blank = orders[4]!;
  const zero = { ...blank, id: "0006", amount: 0 };
  render(
    <PretableSurface
      ariaLabel="Orders"
      columns={columnsForWidth(320)}
      rows={[blank, zero]}
      viewportHeight={320}
      locale="en-US"
      toolPanel={false}
      quickFilter={{
        coverage: "complete",
        generation: 0,
        columns: [
          { id: "id", source: "display" },
          { id: "amount", source: "display" },
        ],
      }}
      summaries={{ filtered: { authority: "engine" } }}
    />,
  );

  const input = screen.getByRole("textbox", { name: "Quick filter in Orders" });
  for (const [text, sum] of [
    [blank.id, "—"],
    ["$0", "$0"],
  ]) {
    fireEvent.change(input, { target: { value: text } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(
        screen
          .getByRole("table")
          .querySelector('[data-pretable-summary-column="amount"]'),
      ).toHaveTextContent(sum);
    });
  }
  expect(screen.getByRole("grid")).toHaveTextContent(zero.id);
  expect(screen.getByRole("grid")).not.toHaveTextContent(blank.id);
});
