"use client";

import { useEffect } from "react";
import { currentLang } from "@/lib/lang";

/**
 * Shows the interface in Kinyarwanda when the visitor chose it.
 *
 * The screens are written in English. After React has drawn a page, this
 * swaps each piece of interface text for its Kinyarwanda version from
 * src/lib/i18n/rw.ts, and keeps doing so as the page changes. Only text that
 * is in the dictionary changes, so names, products, amounts and anything a
 * person typed stay as they are. Mark an element `translate="no"` (or the
 * class `notranslate`) to keep it in its original language.
 */

type Dict = {
  exact: Map<string, string>;
  patterns: { re: RegExp; out: string }[];
};

const ATTRS = ["placeholder", "title", "aria-label", "alt"];
const SKIP = new Set([
  "SCRIPT",
  "STYLE",
  "TEXTAREA",
  "CODE",
  "PRE",
  "NOSCRIPT",
  "SVG",
]);

const DAYS: Record<string, string> = {
  Monday: "Ku wa mbere",
  Tuesday: "Ku wa kabiri",
  Wednesday: "Ku wa gatatu",
  Thursday: "Ku wa kane",
  Friday: "Ku wa gatanu",
  Saturday: "Ku wa gatandatu",
  Sunday: "Ku cyumweru",
  Mon: "Mbe",
  Tue: "Kab",
  Wed: "Gat",
  Thu: "Kan",
  Fri: "Gnu",
  Sat: "Gnd",
  Sun: "Cyu",
};
const MONTHS: Record<string, string> = {
  January: "Mutarama",
  February: "Gashyantare",
  March: "Werurwe",
  April: "Mata",
  May: "Gicurasi",
  June: "Kamena",
  July: "Nyakanga",
  August: "Kanama",
  September: "Nzeri",
  October: "Ukwakira",
  November: "Ugushyingo",
  December: "Ukuboza",
  Jan: "Mut",
  Feb: "Gas",
  Mar: "Wer",
  Apr: "Mat",
  Jun: "Kam",
  Jul: "Nya",
  Aug: "Kan",
  Sep: "Nze",
  Sept: "Nze",
  Oct: "Ukw",
  Nov: "Ugu",
  Dec: "Uku",
};
const DATE_WORD = new RegExp(
  `\\b(${[...Object.keys(DAYS), ...Object.keys(MONTHS)].join("|")})\\b`,
  "g",
);
// A string that is a date (or a date with a time), e.g. "Saturday, 12 December 2026" or "Dec 12, 10:51 PM".
const LOOKS_LIKE_DATE =
  /^(?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*,?\s+)?(?:\d{1,2}\s+[A-Z][a-z]{2,8}|[A-Z][a-z]{2,8}\s+\d{1,2})(?:,?\s+\d{4})?(?:,?\s+(?:at\s+)?\d{1,2}:\d{2}(?:\s*[AP]M)?)?$|^[A-Z][a-z]{2,8}\s+\d{4}$|^[A-Z][a-z]{2,8}$/;

function build(src: Record<string, string>): Dict {
  const exact = new Map<string, string>();
  const patterns: { re: RegExp; out: string }[] = [];
  for (const [en, rw] of Object.entries(src)) {
    if (!rw || rw === en) continue;
    if (/\{\d\}/.test(en)) {
      // A template needs at least two fixed words, so "{0} for {1}" or
      // "Hire {0}" never rewrites someone's own sentence.
      const fixed =
        en.replace(/\{\d\}/g, " ").match(/[A-Za-z][A-Za-z']*/g) ?? [];
      if (fixed.length < 2) continue;
      const body = en
        .split(/(\{\d\})/)
        .map((p) =>
          /^\{\d\}$/.test(p)
            ? `(?<g${p[1]}>.+?)`
            : p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
        )
        .join("");
      patterns.push({ re: new RegExp(`^${body}$`), out: rw });
    } else exact.set(en, rw);
  }
  // Longer templates first, so the most specific one wins.
  patterns.sort((a, b) => b.re.source.length - a.re.source.length);
  return { exact, patterns };
}

function translateText(d: Dict, raw: string): string | null {
  const core = raw.trim();
  if (!core || !/[A-Za-z]/.test(core)) return null;
  const hit = d.exact.get(core) ?? d.exact.get(core.replace(/\s+/g, " "));
  let out: string | undefined = hit;
  if (out === undefined) {
    for (const p of d.patterns) {
      const m = p.re.exec(core);
      if (m) {
        out = p.out.replace(/\{(\d)\}/g, (_, i) => {
          const v = m.groups?.[`g${i}`] ?? "";
          return d.exact.get(v.trim()) ?? v;
        });
        break;
      }
    }
  }
  if (out === undefined && LOOKS_LIKE_DATE.test(core)) {
    const swapped = core
      .replace(DATE_WORD, (w) => DAYS[w] ?? MONTHS[w] ?? w)
      .replace(/\bat\b/, "saa");
    if (swapped !== core) out = swapped;
  }
  if (out === undefined) return null;
  const lead = raw.match(/^\s*/)![0];
  const trail = raw.match(/\s*$/)![0];
  return lead + out + trail;
}

/** React marks every node it has hydrated or created with a `__reactFiber$…` key. */
function hydrated(n: Node | null): boolean {
  if (!n) return false;
  return Object.keys(n).some((k) => k.startsWith("__reactFiber$"));
}

function skipped(el: Element | null): boolean {
  for (let e = el; e; e = e.parentElement) {
    if (SKIP.has(e.tagName.toUpperCase())) return true;
    if (
      e.getAttribute("translate") === "no" ||
      e.classList.contains("notranslate")
    )
      return true;
    if ((e as HTMLElement).isContentEditable) return true;
  }
  return false;
}

export function Translator() {
  useEffect(() => {
    const root = document.documentElement;
    const reveal = () => root.classList.remove("tr-wait");
    if (currentLang() !== "rw") {
      reveal();
      return;
    }
    let observer: MutationObserver | null = null;
    let cancelled = false;
    // What we last wrote into each node, so our own changes aren't redone.
    const written = new WeakMap<Node, string>();

    import("@/lib/i18n/rw")
      .then(({ RW }) => {
        if (cancelled) return;
        const d = build(RW);

        // Text React hasn't hydrated yet must stay as the server sent it, or
        // React reports a mismatch. Those nodes are retried shortly after.
        // Node → when it was first put off; given up on after 10 s.
        const later = new Map<Node, number>();
        const defer = (n: Node) => {
          if (!later.has(n)) later.set(n, Date.now());
          schedule();
        };
        const doText = (n: Text) => {
          const v = n.nodeValue ?? "";
          if (written.get(n) === v) return;
          if (skipped(n.parentElement)) return;
          if (!hydrated(n) && !hydrated(n.parentElement)) {
            defer(n);
            return;
          }
          const t = translateText(d, v);
          if (t !== null && t !== v) {
            written.set(n, t);
            n.nodeValue = t;
          }
        };
        const doAttrs = (el: Element) => {
          // A text box's own words stay as typed, but its hint may change.
          const box = el.tagName === "TEXTAREA" || el.tagName === "INPUT";
          if (box ? skipped(el.parentElement) : skipped(el)) return;
          if (!hydrated(el)) {
            defer(el);
            return;
          }
          for (const a of ATTRS) {
            const v = el.getAttribute(a);
            if (!v) continue;
            const t = translateText(d, v);
            if (t !== null && t !== v) el.setAttribute(a, t);
          }
          if (
            el instanceof HTMLInputElement &&
            (el.type === "submit" || el.type === "button") &&
            el.value
          ) {
            const t = translateText(d, el.value);
            if (t !== null) el.value = t;
          }
        };
        const walk = (start: Node) => {
          if (start.nodeType === Node.TEXT_NODE) return doText(start as Text);
          if (start.nodeType !== Node.ELEMENT_NODE) return;
          doAttrs(start as Element);
          const tw = document.createTreeWalker(
            start,
            NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
          );
          for (let n = tw.nextNode(); n; n = tw.nextNode()) {
            if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
            else doAttrs(n as Element);
          }
        };
        const doTitle = () => {
          const t = translateText(d, document.title);
          if (t) document.title = t;
          else {
            // "Sales · Itekadeck" style titles
            const parts = document.title.split(" · ");
            const tr = parts.map((p) => translateText(d, p) ?? p).join(" · ");
            if (tr !== document.title) document.title = tr;
          }
        };

        let timer: ReturnType<typeof setTimeout> | null = null;
        function schedule() {
          if (!timer) timer = setTimeout(retry, 120);
        }
        function retry() {
          timer = null;
          if (cancelled) return;
          const now = Date.now();
          const nodes = [...later.entries()];
          later.clear();
          for (const [n, since] of nodes) {
            if (!n.isConnected || now - since > 10_000) continue;
            later.set(n, since);
          }
          for (const n of [...later.keys()]) {
            const since = later.get(n)!;
            later.delete(n);
            if (n.nodeType === Node.TEXT_NODE) doText(n as Text);
            else doAttrs(n as Element);
            if (later.has(n)) later.set(n, since);
          }
          if (!later.size) reveal();
        }
        const start = () => {
          if (cancelled) return;
          walk(document.body);
          doTitle();
          root.dataset.tr = "rw";
          if (!later.size) reveal();
          else setTimeout(reveal, 1500);
          observe();
        };

        const observe = () => {
          observer = new MutationObserver((records) => {
            for (const r of records) {
              if (r.type === "characterData") doText(r.target as Text);
              else if (r.type === "attributes") doAttrs(r.target as Element);
              else r.addedNodes.forEach((n) => walk(n));
            }
          });
          observer.observe(document.body, {
            subtree: true,
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: ATTRS,
          });
          const titleEl = document.querySelector("title");
          if (titleEl)
            new MutationObserver(doTitle).observe(titleEl, {
              childList: true,
              characterData: true,
              subtree: true,
            });
        };
        start();
      })
      .catch((e) => {
        console.error("[translator]", e);
        reveal();
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, []);
  return null;
}
