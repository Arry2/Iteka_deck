"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/**
 * Scroll animations for the whole platform. Content that starts below the
 * fold rises into place as it scrolls into view; content already on screen
 * is left alone (page entrance animations handle it). One observer, no
 * libraries; skipped entirely when the device asks for reduced motion.
 */
const SELECTOR = [
  "[data-reveal]",
  ".glass",
  "main section",
  "main article",
  "main h2",
  "tbody > tr",
  "form > *",
  ".rows-enter > *",
].join(",");

const SKIP = "[role=dialog], [data-no-reveal], aside, header, nav, .drawer-right, .fixed";

/**
 * This component lives in the root layout, which hydrates before the page
 * (pages stream in behind a loading boundary). Changing the class of an
 * element React hasn't hydrated yet makes its server HTML disagree with the
 * client render — a hydration error. React tags every node it has claimed with
 * a `__reactFiber$…` key, so we only touch nodes that carry it, and rescan
 * while the rest of the page hydrates. After a few seconds everything is
 * treated as hydrated, in case React ever renames that key.
 */
const FIBER_PREFIX = "__reactFiber$";

/**
 * Only the first page load is hydrated; later page changes render on the client.
 * So we wait once — until the window has loaded and the browser is idle — before
 * hiding anything (it's below the fold, so nobody sees the wait).
 */
let firstLoadSettled: Promise<void> | null = null;
function afterFirstHydration() {
  if (!firstLoadSettled) {
    firstLoadSettled = new Promise<void>((resolve) => {
      const idle = () => {
        const ric = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
        if (ric) ric(() => resolve(), { timeout: 1500 });
        else window.setTimeout(resolve, 300);
      };
      if (document.readyState === "complete") window.setTimeout(idle, 200);
      else window.addEventListener("load", () => window.setTimeout(idle, 200), { once: true });
    });
  }
  return firstLoadSettled;
}
const HYDRATION_GRACE_MS = 4000;
function isHydrated(el: Element, startedAt: number) {
  if (performance.now() - startedAt > HYDRATION_GRACE_MS) return true;
  for (const key in el) if (key.startsWith(FIBER_PREFIX)) return true;
  return false;
}

export function ScrollReveal() {
  const pathname = usePathname();

  useEffect(() => {
    if (typeof window === "undefined" || !("IntersectionObserver" in window)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (pathname.startsWith("/invoice")) return; // print layouts stay static

    const seen = new WeakSet<Element>();
    const startedAt = performance.now();
    const observer = new IntersectionObserver(
      (entries) => {
        let i = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          observer.unobserve(el);
          el.style.animationDelay = `${Math.min(i++, 6) * 70}ms`;
          el.classList.remove("reveal-pending");
          el.classList.add("reveal-in");
          el.addEventListener(
            "animationend",
            () => {
              el.classList.remove("reveal-in");
              el.style.animationDelay = "";
            },
            { once: true },
          );
        }
      },
      // Any pixel in view counts: a ratio threshold can never be met by an element
      // much taller than the screen (a 200-row table), which then stays invisible.
      { rootMargin: "0px 0px -6% 0px", threshold: 0 },
    );

    function scan() {
      const fold = window.innerHeight;
      for (const el of document.querySelectorAll<HTMLElement>(SELECTOR)) {
        if (seen.has(el)) continue;
        if (!isHydrated(el, startedAt)) continue; // look again once React has claimed it
        seen.add(el);
        if (el.closest(SKIP)) continue;
        // A parent that is itself waiting to reveal brings its children with it.
        if (el.parentElement?.closest(".reveal-pending")) continue;
        const rect = el.getBoundingClientRect();
        if (rect.height === 0 || rect.top < fold - 10) continue; // on screen (or hidden) now
        if (rect.height > fold * 1.5) continue; // too tall to animate as one piece; its rows can still rise in
        el.classList.add("reveal-pending");
        observer.observe(el);
      }
    }

    let frame = 0;
    let ready = false;
    let stopped = false;
    const schedule = () => {
      if (!ready) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(scan);
    };
    void afterFirstHydration().then(() => {
      if (stopped) return;
      ready = true;
      schedule();
    });
    // Hydration doesn't change the DOM, so the MutationObserver can't see it finish: rescan a few times.
    const rescans = [120, 400, 1000, 2000, HYDRATION_GRACE_MS + 100].map((ms) => window.setTimeout(schedule, ms));
    const mutations = new MutationObserver(schedule);
    mutations.observe(document.body, { childList: true, subtree: true });
    const reveal = () => document.querySelectorAll(".reveal-pending").forEach((el) => el.classList.remove("reveal-pending"));
    window.addEventListener("beforeprint", reveal);

    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      rescans.forEach((t) => window.clearTimeout(t));
      mutations.disconnect();
      observer.disconnect();
      window.removeEventListener("beforeprint", reveal);
      reveal();
    };
  }, [pathname]);

  return null;
}
