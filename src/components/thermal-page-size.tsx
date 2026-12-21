"use client";

import { useEffect } from "react";

/**
 * Thermal receipts print on one continuous strip. Browsers can't size a page to its
 * content ("80mm auto" is ignored), so this measures the receipt and writes an
 * @page rule with its real height: no cut-off at the end, no blank paper after it.
 * It re-measures whenever the receipt changes size (images, fonts, edits) and just
 * before printing, so the Android app and "Save as PDF" get the right length too.
 */
export function ThermalPageSize({ selector, widthMm, marginMm }: { selector: string; widthMm: number; marginMm: number }) {
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(selector);
    if (!el) return;
    const style = document.createElement("style");
    style.dataset.thermal = "1";
    const update = () => {
      // px → mm, with room for print font metrics and the page margins.
      const contentMm = (el.scrollHeight / 96) * 25.4;
      const mm = Math.max(Math.ceil(contentMm * 1.06) + marginMm * 2 + 8, 60);
      style.textContent = `@page { size: ${widthMm}mm ${mm}mm; margin: ${marginMm}mm; }`;
    };
    update();
    // Appended last so it overrides any fallback @page rule on the page.
    document.body.appendChild(style);
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener("beforeprint", update);
    window.addEventListener("load", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("beforeprint", update);
      window.removeEventListener("load", update);
      style.remove();
    };
  }, [selector, widthMm, marginMm]);
  return null;
}
