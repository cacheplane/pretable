import { expect, test } from "vitest";
import { createNotices, excelValue, fileStem, sheetName } from "../values";
test("preserves calendar values across 1900 and daylight saving boundaries", () => {
  const notices = createNotices();
  for (const [iso, value] of [
    ["1900-01-01", 1],
    ["1900-02-28", 59],
    ["1900-03-01", 61],
    ["2024-03-10", 45361],
    ["9999-12-31", 2958465],
  ]) {
    expect(excelValue(iso, { kind: "date" }, notices)).toEqual({
      kind: "number",
      value,
      format: { kind: "date" },
    });
    expect(excelValue(iso)).toEqual({ kind: "text", value: iso });
  }
  for (const value of ["0000-02-29", "1899-12-31"])
    expect(excelValue(value, { kind: "date" }, notices)).toEqual({
      kind: "text",
      value,
    });
  expect(notices.earlyDate).toBe(2);
  for (const value of [
    "1900-02-29",
    "2024-01-01Z",
    "2024-13-01",
    "20240101",
    1,
  ])
    expect(() => excelValue(value, { kind: "date" })).toThrow("value");
});
test("rounds shortest decimals at ties away from zero, keeping exact digits and rejecting lost integers", () => {
  const n = createNotices();
  for (const [v, value] of [
    [1.111111111111115, 1.11111111111112],
    [-1.111111111111115, -1.11111111111112],
    [9.999999999999996, 10],
    [1.111111111111114e-20, 1.11111111111111e-20],
    [999999999999999, 999999999999999],
    [-0, 0],
  ])
    expect(excelValue(v, undefined, n)).toMatchObject({
      kind: "number",
      value,
    });
  for (const value of [
    BigInt(7),
    1000000000000000,
    Number.MIN_VALUE,
    Infinity,
    -Infinity,
    NaN,
  ])
    expect(excelValue(value, undefined, n)).toEqual({
      kind: "text",
      value: String(value),
    });
  expect(n).toMatchObject({
    rounded: 4,
    longInteger: 2,
    magnitude: 1,
    nonFinite: 3,
  });
  expect(() => excelValue(Number.MAX_SAFE_INTEGER + 1)).toThrow(
    "unsafe-number",
  );
  expect(excelValue(0.125, { kind: "percent", digits: 1 })).toMatchObject({
    kind: "number",
    value: 0.125,
  });
});
test("keeps formula-like inline text, empty strings and booleans separate from blanks", () => {
  for (const value of [
    "",
    "=A1",
    " +",
    "-x",
    "@x",
    "0007",
    "東京\r\n\t🙂",
    "_x000D_",
    "a".repeat(32767),
    "\n".repeat(253),
  ])
    expect(excelValue(value)).toEqual({ kind: "text", value });
  expect(excelValue(true)).toEqual({ kind: "boolean", value: true });
  for (const value of [null, undefined])
    expect(excelValue(value)).toEqual({ kind: "blank" });
  for (const value of [
    {},
    new Date(),
    Symbol("private"),
    "\u0001",
    "\ud800",
    "\udc00",
    "\ufffe",
    "a".repeat(32768),
    "\n".repeat(254),
  ])
    expect(() => excelValue(value)).toThrow("value");
});
test("checks file stems and reserved sheet names", () => {
  expect(fileStem(" orders.XLSX.xlsx ")).toBe("orders");
  for (const value of [
    "",
    " .xlsx",
    "..",
    "a/b",
    "a\\b",
    "con.txt",
    "LPT9",
    "A\u0000",
    "a".repeat(81),
  ])
    expect(() => fileStem(value)).toThrow("filename");
  expect(sheetName("表")).toBe("表");
  for (const value of [
    "",
    " ",
    "History",
    "'Budget",
    "Budget'",
    "[Data]",
    "a/b",
    "a:b",
    "a?".repeat(2),
    "x".repeat(32),
  ])
    expect(() => sheetName(value)).toThrow("sheet-name");
});

test("rounding must never underflow the minimum normal magnitude", () => {
  const notices = createNotices();
  for (const input of [2.2250738585072014e-308, -2.2250738585072014e-308]) {
    expect(excelValue(input, undefined, notices)).toEqual({
      kind: "text",
      value: String(input),
    });
  }
  expect(notices).toMatchObject({ rounded: 0, magnitude: 2 });
});

test("rejects a long invalid filename without backtracking over extension-like text", () => {
  const repeated = ".xLsX".repeat(20_000);
  const start = performance.now();
  expect(() => fileStem(repeated + "!")).toThrow("filename");
  expect(performance.now() - start).toBeLessThan(250);
  expect(fileStem("orders" + repeated)).toBe("orders");
});
