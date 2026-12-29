/* global document, PointerEvent -- mounted Chromium fixture */
// Dispatch at browser coordinates. The mounted surface owns hit testing,
// scrolling, controlled selection reconciliation and opening the review.
export function mountedHandle({ el, cell, history, until }) {
  const viewport = () => el("[data-pretable-scroll-viewport]");
  const handle = () => el("[data-pretable-fill-handle]");
  const feedback = () => el("[data-pretable-fill-feedback]");
  const preview = () => el("[data-pretable-fill-preview]");
  const center = (node) => {
    const { top, height } = node.getBoundingClientRect();
    return top + height / 2;
  };

  async function drag(mode) {
    await until(handle, "Ready handle");
    const grid = viewport();
    const square = handle();
    const { left, width } = square.getBoundingClientRect();
    const clientX = left + width / 2;
    function pointer(type, clientY) {
      const node = document.elementFromPoint(clientX, clientY);
      node.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 1,
          pointerType: "mouse",
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
          buttons: type === "pointerdown" || type === "pointermove" ? 1 : 0,
        }),
      );
    }
    const prior = history.getSnapshot();
    const start = performance.now();
    pointer("pointerdown", center(square));
    let y = center(cell(1));
    pointer("pointermove", y);
    await until(
      () => preview() === cell(1) && feedback().textContent === "1 destination",
      "First handle preview",
    );
    const pointerToPreview = performance.now() - start;

    if (mode !== "cancel") {
      // Hold still across many animation frames and virtual row changes.
      const top = grid.scrollTop;
      y =
        grid.getBoundingClientRect().top +
        grid.clientTop +
        grid.clientHeight -
        2;
      pointer("pointermove", y);
      await until(
        () =>
          grid.scrollTop > top &&
          !preview() &&
          feedback().textContent.startsWith("Up to 15"),
        "Edge scroll to first oversized row",
        480, // Scrolling is time-based. Allow high-refresh displays too.
      );
    }
    if (mode !== "correct") {
      pointer(mode === "cancel" ? "pointercancel" : "pointerup", y);
      await until(
        () => handle() && !preview() && feedback().hidden,
        "Handle after cancellation",
      );
      if (
        el("dialog") ||
        prior !== history.getSnapshot() ||
        cell(0) !== document.activeElement
      )
        throw Error("Cancelled or oversized drag changed state");
      return;
    }
    y = center(cell(15));
    pointer("pointermove", y);
    await until(
      () =>
        cell(15)?.hasAttribute("data-pretable-fill-preview") &&
        feedback().textContent.endsWith("15 destinations"),
      "Corrected handle preview",
    );
    if (history.getSnapshot() !== prior)
      throw Error("Drag acquired a lease before release");
    const release = performance.now();
    pointer("pointerup", y);
    await until(
      () =>
        el("[data-pretable-fill-heading]") === document.activeElement &&
        el("[data-pretable-fill-list]")?.childElementCount === 15 &&
        !preview() &&
        feedback().hidden,
      "Accepted handle drop",
    );
    return { pointerToPreview, releaseToReview: performance.now() - release };
  }

  async function probe() {
    await drag("oversize");
    const retained = [];
    for (let round = 0; round <= 3; round++) {
      if (round) {
        for (let i = 0; i < 20; i++) await drag("cancel");
      }
      globalThis.gc();
      retained.push(performance.memory.usedJSHeapSize);
    }
    return retained;
  }

  // When virtualization removes the source, DOM focus parks on the
  // viewport. The logical cursor must still point at the original cell.
  let focus;
  function correctFrame() {
    if (
      focus?.ref?.rowId !== 0 ||
      focus.columnId !== "amount" ||
      document.activeElement !== (cell(0) ?? viewport()) ||
      !cell(15)
    )
      return false;
    for (let i = 0; i <= 15; i++) {
      const node = cell(i);
      if (
        node &&
        (node.textContent.trim() !== "50" ||
          node.getAttribute("aria-selected") !== "true")
      )
        return false;
    }
    return true;
  }
  async function returnToSource() {
    viewport().scrollTop = 0;
    await until(
      () =>
        cell(0)?.textContent.trim() === "50" &&
        cell(0).getAttribute("aria-selected") === "true",
      "Restored source",
    );
  }
  return {
    probe,
    drop: () => drag("correct"),
    onFocusChange: (next) => {
      focus = next;
    },
    correctFrame,
    returnToSource,
  };
}
