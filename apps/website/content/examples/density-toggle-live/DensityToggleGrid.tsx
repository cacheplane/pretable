"use client";

import { useLayoutEffect, useRef, useState } from "react";

import { PretableSurface } from "@pretable/react";

import { columns } from "./columns";
import { logLines, type LogLine } from "./data";

const VIEWPORT_HEIGHT = 220;

type Density = "compact" | "standard" | "spacious";
const TIERS: Density[] = ["compact", "standard", "spacious"];

export function DensityToggleGrid() {
  const [density, setDensity] = useState<Density>("standard");
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [paddingX, setPaddingX] = useState("");
  const [rowPx, setRowPx] = useState<number | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    // Padding is resolved by the cascade the moment React writes the new
    // attribute, so reading it here is already correct. Row height is not: the
    // engine learns about the swap from its own `MutationObserver`, which
    // delivers on a microtask after this layout effect has run, and re-renders
    // the rows from there. Measuring once would report the previous tier's
    // height. A `ResizeObserver` on the row reports whatever it settles at.
    let observed: HTMLElement | null = null;

    const read = (): void => {
      setPaddingX(
        getComputedStyle(wrapper)
          .getPropertyValue("--pretable-cell-padding-x")
          .trim(),
      );
      const row = wrapper.querySelector<HTMLElement>("[data-pretable-row]");
      if (!row) return;
      setRowPx(row.getBoundingClientRect().height);
      // Re-observing an already-observed element fires a fresh initial
      // callback, so only move the observer when the element itself changed.
      if (row !== observed) {
        observer.disconnect();
        observed = row;
        observer.observe(row);
      }
    };

    const observer = new ResizeObserver(read);
    read();

    return () => observer.disconnect();
    // `ready` runs this again once the grid has drawn its rows.
  }, [density, ready]);

  return (
    <div>
      <div role="group" aria-label="Density" style={{ marginBottom: 8 }}>
        {TIERS.map((tier) => (
          <button
            aria-pressed={density === tier}
            key={tier}
            onClick={() => setDensity(tier)}
            style={{
              marginRight: 8,
              fontWeight: density === tier ? 700 : 400,
            }}
            type="button"
          >
            {tier[0]!.toUpperCase()}
            {tier.slice(1)}
          </button>
        ))}
      </div>
      <div data-density={density} ref={wrapperRef}>
        <PretableSurface<LogLine>
          ariaLabel="Recent log lines"
          columns={columns}
          getRowId={(row) => row.id}
          rows={logLines}
          onGridReady={() => setReady(true)}
          viewportHeight={VIEWPORT_HEIGHT}
        />
      </div>
      <p style={{ margin: "8px 0 0" }}>
        Cell padding: <code>{paddingX || "…"}</code>. The browser resolves it by
        plain CSS inheritance. Row height: <code>{rowPx ?? "…"}px</code>. It
        comes from a token{" "}
        <a href="/docs/theming/density#the-engine-bridge">
          the engine reads in JavaScript
        </a>{" "}
        from the grid&apos;s own element.
      </p>
    </div>
  );
}
