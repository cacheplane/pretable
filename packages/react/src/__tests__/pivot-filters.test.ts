import type { FilterOperator } from "@pretable/core";
import { expect, test } from "vitest";
import { defaults, filterLabel } from "../pivot/messages";

const examples = {
  contains: ["red", 'Field contains "red"'],
  notContains: ["", 'Field does not contain ""'],
  equals: ["007", 'Field equals "007"'],
  notEquals: [0, "Field does not equal 0"],
  startsWith: [" West", 'Field starts with " West"'],
  endsWith: [" ", 'Field ends with " "'],
  gt: [1, "Field is greater than 1"],
  gte: [0, "Field is greater than or equal to 0"],
  lt: [-2, "Field is less than -2"],
  lte: [3, "Field is less than or equal to 3"],
  between: [[0, 12], "Field is between 0 and 12 inclusive"],
  isAnyOf: [["East", "West"], 'Field is any of "East", "West"'],
  isNoneOf: [[false, true], "Field is none of false, true"],
  on: ["2026-05-04", "Field is on 2026-05-04"],
  before: ["2026-05-04", "Field is before 2026-05-04"],
  after: ["2026-05-04", "Field is after 2026-05-04"],
  dateBetween: [
    ["2026-05-01", "2026-05-31"],
    "Field is between 2026-05-01 and 2026-05-31 inclusive",
  ],
  isEmpty: [undefined, "Field is empty"],
  isNotEmpty: [undefined, "Field is not empty"],
} satisfies Record<FilterOperator, [unknown, string]>;

test.each(Object.entries(examples))(
  "describes %s",
  (operator, [value, expected]) => {
    expect(defaults.filter("Field", operator, value)).toBe(expected);
  },
);

test("keeps list separators, whitespace and quotes inside a single literal", () => {
  expect(defaults.filter("Region", "isAnyOf", ["East,West"])).toBe(
    'Region is any of "East,West"',
  );
  expect(
    defaults.filter("Region", "isAnyOf", [' "East", "West" ', "A\tB", ""]),
  ).toBe('Region is any of " \\"East\\", \\"West\\" ", "A\\tB", ""');
});

test("empty selections and empty groups match every record", () => {
  for (const operator of ["isAnyOf", "isNoneOf"] as const) {
    expect(defaults.filter("Region", operator, [])).toBe(
      "Region has no restriction",
    );
  }
  const messages = { ...defaults, unfiltered: "Todos" };
  for (const op of ["and", "or"] as const) {
    expect(filterLabel(messages, String, [{ op, children: [] }])).toBe("Todos");
  }
});

test("keeps unfamiliar operators visible, with or without an operand", () => {
  expect(defaults.filter("Region", "matches", "West")).toBe(
    'Region matches "West"',
  );
  expect(defaults.filter("Region", "isKnown", undefined)).toBe(
    "Region isKnown",
  );
});
