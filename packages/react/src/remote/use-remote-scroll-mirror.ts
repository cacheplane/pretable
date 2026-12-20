import { useLayoutEffect, type RefObject } from "react";

/** Match the scrollable content box, including themed viewport borders. */
export function useRemoteScrollMirror(
  viewportRef: RefObject<HTMLDivElement | null>,
  mirrorRef: RefObject<HTMLElement | null>,
) {
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const body = mirrorRef.current;
    if (!viewport || !body) return;
    const sync = () => {
      body.scrollLeft = viewport.scrollLeft;
    };
    const resize = () => {
      body.style.marginLeft = viewport.clientLeft + "px";
      body.style.width = viewport.clientWidth
        ? viewport.clientWidth + "px"
        : "100%";
      sync();
    };
    resize();
    viewport.addEventListener("scroll", sync, { passive: true });
    const observer =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(resize);
    observer?.observe(viewport);
    return () => {
      viewport.removeEventListener("scroll", sync);
      observer?.disconnect();
    };
  }, [viewportRef, mirrorRef]);
}
