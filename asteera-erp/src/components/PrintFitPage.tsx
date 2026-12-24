"use client";
import { useEffect, useRef } from "react";

// A5 landscape (210x148mm) with 5mm margins (must match `@page bulk-sheet` in globals.css).
const PAGE_W_MM = 200;
const PAGE_H_MM = 137; // 1mm under the 138mm printable height to avoid a spill-over page

function mmToPx(mm: number): number {
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;height:0;width:${mm}mm`;
  document.body.appendChild(probe);
  const px = probe.getBoundingClientRect().width;
  probe.remove();
  return px;
}

/**
 * Wraps one invoice so it always prints on exactly one page.
 * Just before printing, the invoice is laid out at the printable page width,
 * measured, and (only if taller than the page) scaled down with CSS zoom.
 */
export default function PrintFitPage({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const inner = ref.current?.firstElementChild as HTMLElement | null;
    if (!inner) return;

    const reset = () => {
      inner.style.zoom = "";
      inner.style.width = "";
      inner.style.maxWidth = "";
      inner.style.padding = "";
      inner.style.border = "";
      inner.style.margin = "";
    };

    const fit = () => {
      const w = mmToPx(PAGE_W_MM);
      const h = mmToPx(PAGE_H_MM);
      inner.style.maxWidth = "none";
      inner.style.padding = "0";
      inner.style.border = "0";
      inner.style.margin = "0";

      const apply = (s: number) => {
        inner.style.zoom = String(s);
        // zoom shrinks the width too, so widen the layout box to keep filling the page width
        inner.style.width = `${w / s}px`;
        return inner.getBoundingClientRect().height; // already scaled by zoom
      };

      // A wider layout is shorter, so the first (too-small) scale can be raised: iterate to a fixed point.
      let scale = 1;
      for (let i = 0; i < 6; i++) {
        const unscaled = apply(scale) / scale;
        const next = Math.min(1, Math.max(0.25, h / unscaled));
        if (Math.abs(next - scale) < 0.01) break;
        scale = next;
      }
      // Final guarantee: never taller than the page.
      const finalH = apply(scale);
      if (finalH > h) apply(Math.max(0.25, scale * (h / finalH)));
    };

    window.addEventListener("beforeprint", fit);
    window.addEventListener("afterprint", reset);
    return () => {
      window.removeEventListener("beforeprint", fit);
      window.removeEventListener("afterprint", reset);
      reset();
    };
  }, []);

  return <div ref={ref} className="print-page">{children}</div>;
}
