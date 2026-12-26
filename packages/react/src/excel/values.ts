import { dateValueToUtcMs } from "@pretable-internal/calendar-date";
import {
  ExcelError,
  type ExcelCell,
  type ExcelFormat,
  type ExcelNotices,
} from "./types";

export function createNotices(): ExcelNotices {
  return {
    rounded: 0,
    longInteger: 0,
    earlyDate: 0,
    magnitude: 0,
    nonFinite: 0,
    format: 0,
  };
}

// Under /u a valid UTF-16 pair is a single non-surrogate code point.
const malformed = /[\ud800-\udfff\ufffe\uffff]/u;
const invalidXml = /[\x00-\x08\x0b\x0c\x0e-\x1f]/;
const control = /[\x00-\x1f\x7f-\x9f]/;

export function checkedText(text: string): string {
  if (
    typeof text !== "string" ||
    text.length > 32767 ||
    invalidXml.test(text) ||
    malformed.test(text)
  )
    throw new ExcelError("value");
  if (text.length > 253) {
    let count = 0;
    for (let at = text.indexOf("\n"); at >= 0; at = text.indexOf("\n", at + 1))
      if (++count > 253) throw new ExcelError("value");
  }
  return text;
}

export function fileStem(input: string): string {
  const name = input.trim();
  let end = name.length;
  while (end >= 5 && name.slice(end - 5, end).toLowerCase() === ".xlsx")
    end -= 5;
  const stem = name.slice(0, end).trim();
  if (
    !stem ||
    stem.length > 80 ||
    control.test(input) ||
    malformed.test(stem) ||
    /[<>:"/\\|?*]|\.$/.test(stem) ||
    /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(stem)
  )
    throw new ExcelError("filename");
  return stem;
}

export function sheetName(name: string): string {
  if (
    !name.trim() ||
    name.length > 31 ||
    control.test(name) ||
    malformed.test(name) ||
    /[\\/:?*[\]]|^'|'$/.test(name) ||
    name.trim().toLowerCase() === "history"
  )
    throw new ExcelError("sheet-name");
  return name;
}

export function checkedFormat(format: ExcelFormat): ExcelFormat {
  // Copy only the allowlisted fields before transport to the worker.
  const { kind } = format;
  if (kind === "integer" || kind === "text" || kind === "date") return { kind };
  if (
    "digits" in format &&
    Number.isInteger(format.digits) &&
    format.digits >= 0 &&
    format.digits <= 6
  ) {
    const digits = format.digits;
    if (kind === "decimal" || kind === "percent") return { kind, digits };
    if (
      kind === "currency" &&
      typeof format.currency === "string" &&
      /^[A-Z]{3}$/.test(format.currency)
    )
      return { kind, currency: format.currency, digits };
  }
  throw new ExcelError("value");
}

// Round the decimal rendered by ECMAScript, not a binary approximation of
// that decimal. The retained 15 digits and carry fit in a safe integer.
function rounded(value: number) {
  const magnitude = Math.abs(value);
  const spelling = String(magnitude);
  if (spelling.length <= 15) return value;
  const [mantissa, exponent = "0"] = spelling.split("e");
  const point = mantissa!.indexOf(".");
  const digits = mantissa!.replace(".", "").replace(/^0+/, "");
  if (digits.length <= 15) return value;
  const scale =
    Number(exponent) -
    (point < 0 ? 0 : mantissa!.length - point - 1) +
    digits.length -
    15;
  const first = Number(digits.slice(0, 15)) + Number(digits[15]! >= "5");
  return Math.sign(value) * Number(first + "e" + scale);
}

export function excelValue(
  value: unknown,
  format?: ExcelFormat,
  notices?: ExcelNotices,
): ExcelCell {
  if (value == null) return { kind: "blank" };
  if (
    typeof value !== "string" &&
    typeof value !== "boolean" &&
    typeof value !== "bigint" &&
    typeof value !== "number"
  )
    throw new ExcelError("value");
  if (format?.kind === "date") {
    if (typeof value !== "string") throw new ExcelError("value");
    const timestamp = dateValueToUtcMs(value);
    if (!Number.isFinite(timestamp)) throw new ExcelError("value");
    if (value < "1900-01-01") {
      if (notices) notices.earlyDate++;
      return { kind: "text", value };
    }
    const days = (timestamp - Date.UTC(1899, 11, 31)) / 86400000;
    return { kind: "number", value: days + (days >= 60 ? 1 : 0), format };
  }
  if (typeof value === "string")
    return { kind: "text", value: checkedText(value) };
  if (typeof value === "boolean")
    return format?.kind === "text"
      ? { kind: "text", value: String(value) }
      : { kind: "boolean", value };
  if (
    typeof value === "number" &&
    Number.isInteger(value) &&
    !Number.isSafeInteger(value)
  )
    throw new ExcelError("unsafe-number");
  if (
    typeof value === "bigint" ||
    (Number.isInteger(value) && Math.abs(value) >= 1e15)
  ) {
    if (notices) notices.longInteger++;
    return { kind: "text", value: checkedText(String(value)) };
  }
  if (!Number.isFinite(value)) {
    if (notices) notices.nonFinite++;
    return { kind: "text", value: String(value) };
  }
  const result = Number.isInteger(value) ? value || 0 : rounded(value);
  // Rounding the smallest normal decimal can itself produce a subnormal.
  if (
    value !== 0 &&
    Math.min(Math.abs(value), Math.abs(result)) < 2.2250738585072014e-308
  ) {
    if (notices) notices.magnitude++;
    return { kind: "text", value: String(value) };
  }
  if (format?.kind === "text") return { kind: "text", value: String(value) };
  if (notices && result !== value) notices.rounded++;
  return { kind: "number", value: result, format };
}
