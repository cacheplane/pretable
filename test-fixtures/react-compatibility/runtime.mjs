import { JSDOM } from "jsdom";
import { createElement, Fragment, useState } from "react";
import { renderToString } from "react-dom/server";

import { createExcelExport, ExcelExportButton } from "@pretable/react/excel";

const dom = new JSDOM('<div id="root"></div>', {
  pretendToBeVisual: true,
  url: "https://pretable.invalid/",
});
// React 18 detects native input support once, when React DOM loads. Load
// the browser renderer with a DOM, then import and render the grid without
// browser globals, as on a server.
globalThis.window = dom.window;
globalThis.document = dom.window.document;
const { hydrateRoot } = await import("react-dom/client");
delete globalThis.document;
delete globalThis.window;

const {
  PretableBadge,
  PretableOverlayProvider,
  PretableCheckbox,
  PretableSelect,
  PretableTextInput,
  PretableTextarea,
  PretableSurface,
} = await import("@pretable/react");

const gridRef = { current: null };
const grant = {
  sourceId: "people",
  generation: 1,
  coverage: "complete",
  views: ["table"],
  fields: ["name"],
};
let reads = 0;
const excelExport = createExcelExport({
  sourceId: grant.sourceId,
  scope: {
    getSnapshot: () => {
      reads++;
      return grant;
    },
    subscribe: () => () => {},
  },
  createWorker() {
    throw new Error("A review must not create a worker");
  },
});
const grid = createElement(PretableSurface, {
  ariaLabel: "People",
  rows: [
    { id: "1", name: "Ada" },
    { id: "2", name: "Grace" },
  ],
  columns: [{ id: "name", header: "Name" }],
  viewportHeight: 260,
  quickFilter: {
    coverage: "complete",
    columns: [{ id: "name", source: "display" }],
    generation: 1,
  },
  find: {
    coverage: "complete",
    columns: [{ id: "name", source: "display" }],
    generation: 1,
  },
  selectionStatistics: {
    coverage: "complete",
    columns: ["name"],
    generation: 1,
  },
  state: {
    selection: {
      anchor: null,
      ranges: [
        {
          startRowId: "1",
          endRowId: "2",
          startColumnId: "name",
          endColumnId: "name",
        },
      ],
    },
  },
  excelExport,
  onGridReady: (handle) => {
    gridRef.current = handle;
  },
});

function CompatibilityApp() {
  const [count, setCount] = useState(0);
  return createElement(
    Fragment,
    null,
    createElement(
      "button",
      {
        "data-count": String(count),
        onClick: () => setCount((value) => value + 1),
        type: "button",
      },
      createElement(PretableBadge, { tone: "positive" }, "Ready"),
      createElement("span", { "data-value": "" }, String(count)),
    ),
    createElement(ExcelExportButton, { gridRef }),
    grid,
  );
}

const serverMarkup = renderToString(createElement(CompatibilityApp));
if (
  !serverMarkup.includes("Ready") ||
  !serverMarkup.includes('data-count="0"')
) {
  throw new Error(`Unexpected server markup: ${serverMarkup}`);
}

const container = dom.window.document.getElementById("root");
container.innerHTML = serverMarkup;
const previousGlobals = new Map();
for (const [name, value] of Object.entries({
  Event: dom.window.Event,
  HTMLElement: dom.window.HTMLElement,
  MouseEvent: dom.window.MouseEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle,
  requestAnimationFrame: dom.window.requestAnimationFrame,
  cancelAnimationFrame: dom.window.cancelAnimationFrame,
  Node: dom.window.Node,
  document: dom.window.document,
  navigator: dom.window.navigator,
  window: dom.window,
})) {
  previousGlobals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value,
    writable: true,
  });
}

const recoverableErrors = [];
const unexpectedErrors = [];
const onError = (event) => {
  unexpectedErrors.push(String(event.error ?? event.message ?? event));
};
dom.window.addEventListener("error", onError);
const onUnhandledRejection = (reason) => unexpectedErrors.push(String(reason));
process.on("unhandledRejection", onUnhandledRejection);

const root = hydrateRoot(container, createElement(CompatibilityApp), {
  onRecoverableError(error) {
    recoverableErrors.push(String(error));
  },
});

const waitFor = async (predicate, label) => {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

await waitFor(() => container.querySelector("button") !== null, "hydration");
const beforeInteraction = container.querySelector("[data-value]")?.textContent;
container
  .querySelector("button")
  .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
await waitFor(
  () => container.querySelector("[data-value]")?.textContent === "1",
  "hydrated interaction",
);
const afterInteraction = container.querySelector("[data-value]")?.textContent;
await waitFor(() => gridRef.current !== null, "hydrated grid handle");
await waitFor(
  () =>
    container
      .querySelector('[aria-label="Selection statistics"]')
      ?.textContent.includes("No numbers"),
  "selection statistics after hydration",
);
const findButton = () =>
  [...container.querySelectorAll("button")].find(
    (button) => button.textContent.trim() === "Find",
  );
findButton().click();
const field = () => container.querySelector('[role="search"] input');
await waitFor(
  () => field() && document.activeElement === field(),
  "Find focus",
);
Object.getOwnPropertyDescriptor(
  dom.window.HTMLInputElement.prototype,
  "value",
).set.call(field(), "ada");
field().dispatchEvent(new dom.window.Event("input", { bubbles: true }));
await waitFor(
  () =>
    container.querySelector('[role="search"]')?.textContent.includes("1 of 1"),
  "Find after hydration",
);
field().dispatchEvent(
  new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
);
await waitFor(() => !field() && findButton(), "Find dismissal");
const quick = container.querySelector('[aria-label="Quick filter in People"]');
Object.getOwnPropertyDescriptor(
  dom.window.HTMLInputElement.prototype,
  "value",
).set.call(quick, "Ada");
quick.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
await waitFor(
  () =>
    container.querySelector("[data-pretable-quick-filter-count]")
      ?.textContent === "1 of 2 rows" &&
    !container.querySelector('[role="grid"]').textContent.includes("Grace"),
  "Quick Filter after hydration",
);
container.querySelector('[aria-label="Clear quick filter"]').click();
await waitFor(
  () =>
    container.querySelector("[data-pretable-quick-filter-count]")
      ?.textContent === "2 of 2 rows" &&
    container.querySelector('[role="grid"]').textContent.includes("Grace"),
  "Clear Quick Filter",
);
if (reads !== 0) throw new Error("Export scope read before review");
container.querySelector("[data-pretable-excel-button]").click();
await waitFor(
  () => container.querySelector("dialog table") !== null,
  "Excel preview",
);
if (!container.querySelector("dialog table").textContent.includes("Ada"))
  throw new Error("Missing Excel preview");
container.querySelector("dialog button").click();
await waitFor(
  () => !container.querySelector("dialog"),
  "Excel dialog dismissal",
);
// Exercise the composed refs in the packed package under every supported
// runtime. A cleanup-returning consumer callback must work through the kit's
// adapter even on React 18, where the DOM ref itself must return void.
const attached = [];
const detached = [];
const nullCalls = [];
const controlRef = (name) => (node) => {
  if (node === null) {
    nullCalls.push(name);
    return;
  }
  attached.push(name);
  return () => detached.push(name);
};
const portalHost = dom.window.document.createElement("div");
dom.window.document.body.append(portalHost);
root.render(
  createElement(
    PretableOverlayProvider,
    { container: portalHost },
    createElement(PretableCheckbox, {
      "aria-label": "Compatibility checkbox",
      checked: false,
      onCheckedChange: () => {},
      ref: controlRef("checkbox"),
    }),
    createElement(PretableSelect, {
      "aria-label": "Compatibility select",
      value: "one",
      options: [{ value: "one", label: "One" }],
      onChange: () => {},
      ref: controlRef("select"),
    }),
    createElement(PretableTextarea, {
      "aria-label": "Compatibility notes",
      ref: controlRef("textarea"),
    }),
    createElement(PretableTextInput, {
      "aria-label": "Compatibility input",
      ref: controlRef("input"),
    }),
  ),
);
await waitFor(() => attached.length === 4, "control ref attachment");
container
  .querySelector("[data-pretable-select]")
  .dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
await waitFor(
  () => portalHost.querySelector('[role="listbox"]') !== null,
  "scoped portal attachment",
);
root.unmount();
if (portalHost.childNodes.length !== 0)
  throw new Error("Scoped portal did not detach");
portalHost.remove();
if (detached.length !== 4 || nullCalls.length !== 0) {
  throw new Error(
    `Control ref cleanup failed: ${JSON.stringify({ attached, detached, nullCalls })}`,
  );
}
await new Promise((resolve) => setTimeout(resolve, 0));

process.off("unhandledRejection", onUnhandledRejection);
dom.window.removeEventListener("error", onError);
const evidence = {
  afterInteraction,
  beforeInteraction,
  containerEmptyAfterUnmount: container.childNodes.length === 0,
  recoverableErrors,
  serverMarkup,
  unexpectedErrors,
};

for (const [name, descriptor] of previousGlobals) {
  if (descriptor === undefined) delete globalThis[name];
  else Object.defineProperty(globalThis, name, descriptor);
}
dom.window.close();
console.log(JSON.stringify(evidence));
