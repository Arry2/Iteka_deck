"use client";

import { useEffect, useState } from "react";

/**
 * Animates the number inside an already-formatted string ("$12,480.50",
 * "1 204", "RWF 98,000") from zero, keeping its prefix, suffix, separators and
 * decimals. Server HTML contains the final value, so nothing breaks without JS.
 */
export function CountUp({ value, duration = 1100 }: { value: string; duration?: number }) {
  const [shown, setShown] = useState(value);

  useEffect(() => {
    const match = value.match(/-?\d[\d,.\s\u00a0\u202f]*/);
    if (!match) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const raw = match[0].trimEnd();
    const start = match.index ?? 0;
    const prefix = value.slice(0, start);
    const suffix = value.slice(start + raw.length);
    // Work out the decimal separator: the last . or , followed by 1-2 digits at the end.
    const dec = raw.match(/[.,](\d{1,2})$/);
    const decimals = dec ? dec[1].length : 0;
    const decimalChar = dec ? raw[raw.length - decimals - 1] : "";
    const groupChar = raw.replace(/\d/g, "").replace(decimalChar && decimals ? decimalChar : "", "")[0] ?? "";
    const target = Number(raw.replace(/[^\d.,-]/g, "").split(groupChar || "\u0000").join("").replace(",", "."));
    if (!Number.isFinite(target) || target === 0) return;

    const format = (n: number) => {
      const fixed = Math.abs(n).toFixed(decimals);
      const [intPart, fracPart] = fixed.split(".");
      const grouped = groupChar ? intPart.replace(/\B(?=(\d{3})+(?!\d))/g, groupChar) : intPart;
      return `${n < 0 ? "-" : ""}${grouped}${decimals ? decimalChar + fracPart : ""}`;
    };

    let frame = 0;
    const begin = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - begin) / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      setShown(t >= 1 ? value : `${prefix}${format(target * eased)}${suffix}`);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, duration]);

  return <span className="tabular-nums">{shown}</span>;
}
