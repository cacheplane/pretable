import { execFileSync } from "node:child_process";
import { expect, test, type Download, type Page } from "@playwright/test";

import { waitForGridReady } from "./helpers";

const example = '[data-example-id="export-excel"]';

async function open(page: Page, fixture = false) {
  await page.goto(
    fixture ? "/fixtures/excel-export" : "/docs/grid/excel-export",
    {
      waitUntil: "domcontentloaded",
    },
  );
  if (!fixture) await page.locator(example).scrollIntoViewIfNeeded();
  await waitForGridReady(page, fixture ? undefined : example);
  const trigger = page.getByRole("button", {
    name: "Export Excel",
    exact: true,
  });
  const dialog = page.getByRole("dialog", { name: "Export to Excel" });
  const input = dialog.getByRole("textbox", { name: "File name" });
  const prepare = dialog.getByRole("button", { name: "Prepare workbook" });
  const download = dialog.getByRole("button", { name: "Download" });
  const preview = dialog.getByRole("table", { name: "Worksheet preview" });
  const downloads: Download[] = [];
  page.on("download", (file) => downloads.push(file));
  return { trigger, dialog, input, prepare, download, preview, downloads };
}

// Read the browser's file with the system ZIP reader and the browser's XML
// parser, independently of the workbook writer and its compression library.
async function workbook(page: Page, file: Download, name: string) {
  expect(file.suggestedFilename()).toBe(name);
  const path = await file.path();
  const part = (entry: string) =>
    execFileSync("unzip", ["-p", path, "xl/" + entry], { encoding: "utf8" });
  return page.evaluate(
    ({ book, styles, sheet }) => {
      function parse(source: string) {
        const xml = new DOMParser().parseFromString(source, "application/xml");
        if (xml.querySelector("parsererror, f, pivotCache, hyperlink"))
          throw new Error("Invalid or interactive workbook");
        return xml;
      }
      const style = parse(styles);
      const formats = style.querySelectorAll("cellXfs > xf");
      const cells = Array.from(parse(sheet).querySelectorAll("c"), (cell) => {
        const index = Number(cell.getAttribute("s"));
        const id = formats[index].getAttribute("numFmtId");
        const code = style
          .querySelector(`numFmt[numFmtId="${id}"]`)
          ?.getAttribute("formatCode");
        return [
          cell.getAttribute("r")!,
          {
            type: cell.getAttribute("t") ?? "n",
            value: cell.textContent,
            format: code ?? id,
          },
        ] as const;
      });
      return {
        names: Array.from(parse(book).querySelectorAll("sheet"), (s) =>
          s.getAttribute("name"),
        ),
        cells: Object.fromEntries(cells),
      };
    },
    {
      book: part("workbook.xml"),
      styles: part("styles.xml"),
      sheet: part("worksheets/sheet1.xml"),
    },
  );
}

const usd = (value: string) => ({ type: "n", value, format: '"USD" #,##0' });
const count = (value: string) => ({ type: "n", value, format: "1" });

test("table keeps leading zeros, calendar dates and currency through a second user gesture", async ({
  page,
}) => {
  const { trigger, dialog, input, preview, download, downloads } =
    await open(page);
  await trigger.press("Enter");
  await expect(input).toBeFocused();
  await expect(input).toHaveValue("orders");
  await expect(preview).toContainText("0001");
  await input.fill("quarterly.xlsx");
  const started = page.waitForEvent("worker");
  await input.press("Enter");
  await started;
  await expect(download).toBeFocused({ timeout: 20_000 });
  await download.evaluate((button: HTMLButtonElement) => button.click());
  await expect(download).toBeFocused();
  expect(downloads).toHaveLength(0);
  const pending = page.waitForEvent("download");
  await download.press("Enter");
  const { names, cells } = await workbook(
    page,
    await pending,
    "quarterly.xlsx",
  );
  expect(names).toEqual(["Table"]);
  expect(cells.A2).toMatchObject({ type: "inlineStr", value: "0001" });
  expect(cells.B2).toEqual({ type: "n", value: "46095", format: "14" });
  expect(cells.E2).toEqual(usd("100"));
  expect(cells.E5).toEqual(usd("20"));
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(downloads).toHaveLength(1);
});

test("applied pivot counts the missing order without diluting the average", async ({
  page,
}) => {
  const { trigger, dialog, input, preview, prepare, download } =
    await open(page);
  const figure = page.locator(example);
  await figure.getByRole("button", { name: "Pivot", exact: true }).click();
  const q2 = figure.getByRole("gridcell", { name: /^West, Q2, Count records/ });
  for (const missing of [false, true]) {
    if (missing)
      await figure.getByRole("button", { name: "Add missing amount" }).click();
    const q2Count = missing ? "4" : "3";
    await expect(q2).toHaveText(q2Count);
    await trigger.click();
    await expect(input).toHaveValue("orders-pivot");
    await expect(dialog).toContainText("Applied pivot · Values only");
    await expect(preview.getByText("$40", { exact: true })).toHaveCount(2);
    await prepare.click();
    await expect(download).toBeFocused({ timeout: 20_000 });
    const pending = page.waitForEvent("download");
    await download.click();
    const { names, cells } = await workbook(
      page,
      await pending,
      "orders-pivot.xlsx",
    );
    expect(names).toEqual(["Pivot"]);
    expect(Object.keys(cells)).toHaveLength(28);
    expect([cells.A3.value, cells.A4.value]).toEqual(["West", "All regions"]);
    expect([cells.B1.value, cells.C1.value, cells.G1.value]).toEqual([
      "Q1",
      "Q1",
      "Total",
    ]);
    expect([cells.F2.value, cells.G2.value]).toEqual([
      "Count records",
      "Average Amount",
    ]);
    for (const row of [3, 4]) {
      expect(cells["B" + row]).toEqual(count("1"));
      expect(cells["C" + row]).toEqual(usd("100"));
      expect(cells["D" + row]).toEqual(count(q2Count));
      expect(cells["E" + row]).toEqual(usd("20"));
      expect(cells["F" + row]).toEqual(count(missing ? "5" : "4"));
      expect(cells["G" + row]).toEqual(usd("40"));
    }
  }
});

test("Escape cancels preparation while the worker script is still loading", async ({
  page,
}) => {
  const { trigger, dialog, input, prepare, downloads } = await open(page, true);
  await trigger.click();
  await expect(input).toBeFocused();
  // Delay script requests only after hydration so the tiny report cannot
  // finish in the interval between the Prepare and Escape key events.
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/*", async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await prepare.click();
    await expect(dialog.getByRole("progressbar")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
  await trigger.click();
  await expect(input).toBeFocused();
  expect(downloads).toHaveLength(0);
});

for (const phase of ["table preview", "ready pivot"]) {
  test(
    "access withdrawal removes the " + phase + " report and prevents delivery",
    async ({ page }) => {
      const { trigger, dialog, preview, prepare, download, downloads } =
        await open(page, true);
      const pivot = phase === "ready pivot";
      if (pivot) {
        await page.getByRole("button", { name: "Pivot", exact: true }).click();
        await expect(
          page.getByRole("gridcell", { name: /^West, Q2, Count records/ }),
        ).toHaveText("3");
      }
      await trigger.click();
      await expect(preview).toContainText(pivot ? "$40" : "0001");
      if (pivot) {
        await prepare.click();
        await expect(download).toBeFocused({ timeout: 20_000 });
        await expect(dialog).toContainText("orders-pivot.xlsx");
      }
      await page.evaluate(() =>
        window.dispatchEvent(new Event("revoke-export")),
      );
      const failure = dialog.getByText("Export is no longer available.");
      await expect(failure).toBeFocused();
      await expect(dialog).not.toContainText(/0001|\$40|orders(-pivot)?\.xlsx/);
      await expect(preview).toHaveCount(0);
      await expect(download).toHaveCount(0);
      await expect(prepare).toHaveCount(0);
      await page.keyboard.press("Escape");
      await trigger.click();
      await expect(failure).toBeFocused();
      expect(downloads).toHaveLength(0);
    },
  );
}
