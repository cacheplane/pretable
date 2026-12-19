import { expect, test, type Page } from "@playwright/test";

const cells = (page: Page) => page.getByRole("gridcell");
const undo = (page: Page) => page.getByRole("button", { name: /^Annuler/ });
const redo = (page: Page) => page.getByRole("button", { name: /^Rétablir/ });

async function edit(page: Page) {
  await cells(page).first().dblclick();
  const input = page.getByRole("textbox");
  await input.fill("  Alice  ");
  await input.press("Enter");
  await expect(cells(page).first()).toHaveJSProperty("textContent", "Alice");
  await expect(undo(page)).toHaveAccessibleName("Annuler la modification");
}

async function paste(page: Page, text: string) {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await cells(page).first().click();
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await page.keyboard.press("ControlOrMeta+v");
}

for (const owner of ["rows", "model"]) {
  test.describe(owner, () => {
    test.beforeEach(async ({ page }) => {
      await page.goto("/?history=" + owner);
      await expect(undo(page)).toHaveAttribute("aria-disabled", "true");
      await expect(redo(page)).toHaveAttribute("aria-disabled", "true");
    });

    test("normalizes once and leaves native undo to the active editor", async ({
      page,
    }) => {
      await edit(page);
      await cells(page).first().dblclick();
      const input = page.getByRole("textbox");
      await input.selectText();
      await input.pressSequentially("x");
      await expect(input).toHaveValue("x");
      await input.press("ControlOrMeta+z");
      await expect(input).toHaveValue("Alice");
      await input.press("Escape");
      await cells(page).first().click();
      await page.keyboard.press("ControlOrMeta+z");
      await expect(cells(page).first()).toHaveText("Ada");
      await page.keyboard.press("ControlOrMeta+Shift+z");
      await expect(cells(page).first()).toHaveJSProperty(
        "textContent",
        "Alice",
      );
      await undo(page).click();
      await expect(undo(page)).toHaveAttribute("aria-disabled", "true");
      await expect(undo(page)).toBeFocused();
      await redo(page).click();
      await expect(redo(page)).toBeFocused();
      await expect(cells(page).first()).toHaveText("Alice");
    });

    test("undoes a hidden row while keeping the visible cell focused", async ({
      page,
    }) => {
      await edit(page);
      const filter = page.getByRole("checkbox", {
        name: "Afficher uniquement Bruno",
      });
      await filter.check();
      await expect(cells(page)).toHaveText(["Bruno", "Paris"]);
      await cells(page).first().click();
      await page.keyboard.press("Control+z");
      await expect(redo(page)).toHaveAccessibleName("Rétablir la modification");
      await expect(cells(page)).toHaveText(["Bruno", "Paris"]);
      await expect(cells(page).first()).toBeFocused();
      await filter.uncheck();
      await expect(cells(page).first()).toHaveText("Ada");
    });

    test("vetoes the whole paste and reports skipped cells separately", async ({
      page,
    }) => {
      await paste(page, "Eva\tLyon\nBloqué\tNice");
      await expect(page.getByRole("status")).toHaveText("Opération refusée.");
      await expect(cells(page)).toHaveText(["Ada", "Lille", "Bruno", "Paris"]);
      await expect(undo(page)).toHaveAttribute("aria-disabled", "true");

      await paste(page, "Eva\tLyon\nLuc\t123\nZoe\tTours");
      await expect(page.getByRole("status")).toHaveText(
        "Collage de 3 cellules. Refusées 1. Hors grille 2.",
      );
      await expect(cells(page)).toHaveText(["Eva", "Lyon", "Luc", "Paris"]);
      await expect(undo(page)).toHaveAccessibleName(
        "Annuler le collage (3 cellules)",
      );
      await page.keyboard.press("Control+z");
      await expect(cells(page)).toHaveText(["Ada", "Lille", "Bruno", "Paris"]);
      await page.keyboard.press("Control+y");
      await expect(cells(page)).toHaveText(["Eva", "Lyon", "Luc", "Paris"]);
    });

    test("announces one private conflict and keeps the batch intact until cleared", async ({
      page,
    }) => {
      await paste(page, "Eva\tLyon\nLuc\tNice");
      await expect(cells(page)).toHaveText(["Eva", "Lyon", "Luc", "Nice"]);
      await page
        .getByRole("button", { name: "Modifier la dernière ville" })
        .click();
      await expect(cells(page).last()).toHaveText("Tours");
      const live = page.getByRole("status");
      await live.evaluate((node) => {
        const messages: string[] = [];
        new MutationObserver(() => {
          if (node.textContent) messages.push(node.textContent);
          node.dataset.observed = JSON.stringify(messages);
        }).observe(node, {
          childList: true,
          characterData: true,
          subtree: true,
        });
      });
      await undo(page).click();
      const conflict = "Annulation impossible. Une valeur a changé.";
      await expect(live).toHaveText(conflict);
      await expect(cells(page)).toHaveText(["Eva", "Lyon", "Luc", "Tours"]);
      await expect(undo(page)).toHaveAccessibleName(
        "Annuler le collage (4 cellules)",
      );
      await expect(redo(page)).toHaveAttribute("aria-disabled", "true");
      await expect(live).toHaveAttribute(
        "data-observed",
        JSON.stringify([conflict]),
      );
      await page.getByRole("button", { name: "Effacer l’historique" }).click();
      await expect(undo(page)).toHaveAttribute("aria-disabled", "true");
      await expect(cells(page).last()).toHaveText("Tours");
    });
  });
}
