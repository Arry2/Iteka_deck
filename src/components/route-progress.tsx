"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/**
 * Glowing progress bar that starts the moment an internal link is clicked
 * (not after the page arrives), trickles while the page loads, and finishes
 * when the new route renders.
 */
export function RouteProgress() {
  const pathname = usePathname();
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const started = useRef(false);

  useEffect(() => {
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a");
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || !href.startsWith("/") || href.startsWith("//") || href.startsWith("/api/")) return;
      const next = new URL(href, window.location.href);
      if (next.pathname === window.location.pathname && next.search === window.location.search) return;
      started.current = true;
      setVisible(true);
      setProgress(12);
      window.clearInterval(timer.current);
      timer.current = window.setInterval(() => {
        // Ease towards 90% — never "finishes" until the route actually changes.
        setProgress((p) => (p < 90 ? p + (90 - p) * 0.12 : p));
      }, 180);
    }
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.clearInterval(timer.current);
    };
  }, []);

  useEffect(() => {
    if (!started.current) return;
    started.current = false;
    window.clearInterval(timer.current);
    const frame = requestAnimationFrame(() => setProgress(100));
    const hide = window.setTimeout(() => {
      setVisible(false);
      setProgress(0);
    }, 450);
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(hide);
    };
  }, [pathname]);

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[70] h-[3px]"
      style={{ opacity: visible ? 1 : 0, transition: "opacity 0.35s ease" }}
      aria-hidden
    >
      <div
        className="route-bar h-full"
        style={{ width: `${progress}%`, transition: "width 0.3s cubic-bezier(0.16, 1, 0.3, 1)" }}
      />
    </div>
  );
}
