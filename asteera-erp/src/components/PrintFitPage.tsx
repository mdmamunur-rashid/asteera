"use client";
import { useEffect, useRef } from "react";

// A4 with 8mm margins (must match `@page bulk-sheet` in globals.css).
const PAGE_W_MM = 194;
const PAGE_H_MM = 280; // 1mm under the 281mm printable height to avoid a spill-over page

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
      inner.style.zoom = "1";
      inner.style.maxWidth = "none";
      inner.style.width = `${w}px`;
      inner.style.padding = "0";
      inner.style.border = "0";
      inner.style.margin = "0";
      const need = inner.getBoundingClientRect().height;
      const scale = need > h ? Math.max(0.25, h / need) : 1;
      inner.style.zoom = String(scale);
      // zoom shrinks the width too, so widen the layout box to keep filling the page width
      inner.style.width = `${w / scale}px`;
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
