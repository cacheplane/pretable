/**
 * Sends the page's `copy` or `paste` events to the focused element inside
 * `node` when the browser aimed them somewhere else.
 *
 * Chromium and WebKit fire these at the focused cell. Firefox fires them at the
 * text selection, and at `<body>` when there is none, unless a text field has
 * focus. A cell is not a text field, so there the event never reaches the grid
 * or anything wrapped around it.
 *
 * The replacement bubbles from the focused element, so listeners between it and
 * the document see one event in every browser. It shares the original's
 * clipboard data, and cancelling it cancels the original.
 */
export function forwardClipboardEvent(
  node: HTMLElement,
  type: "copy" | "paste",
): () => void {
  const doc = node.ownerDocument;
  const forward = (event: ClipboardEvent) => {
    const root = node.getRootNode() as Document | ShadowRoot;
    const focused = root.activeElement;
    if (!focused || !node.contains(focused)) return;
    const path = event.composedPath();
    // Already on its way here. A listener on the document sees an event from a
    // closed shadow tree start at the host.
    if (path.includes(node) || ("host" in root && path.includes(root.host)))
      return;
    // Text selected outside the grid is what the reader is copying. Focus can
    // still be on a cell: a script that copies through a selection leaves it.
    if (type === "copy") {
      const selection = doc.getSelection();
      if (
        selection &&
        !selection.isCollapsed &&
        !node.contains(selection.anchorNode)
      )
        return;
    }
    // The replacement stands in for this one, so nothing sees both. That also
    // keeps a grid around this one from forwarding it a second time.
    event.stopImmediatePropagation();
    const replacement = new Event(type, {
      bubbles: true,
      cancelable: true,
      composed: true,
    });
    // Firefox empties the data of a scripted ClipboardEvent, so the original's
    // is handed over as it is.
    Object.defineProperty(replacement, "clipboardData", {
      value: event.clipboardData,
    });
    if (!focused.dispatchEvent(replacement)) event.preventDefault();
  };
  doc.addEventListener(type, forward, true);
  return () => doc.removeEventListener(type, forward, true);
}
