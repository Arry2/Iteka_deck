"use client";

import { useSyncExternalStore } from "react";
import { LANGS, currentLang, setLang, type Lang } from "@/lib/lang";

const noop = () => () => {};

/** English / Kinyarwanda. Labels are never translated, so each language is
 *  always findable by its own name. */
export function LanguageSwitch({ compact = false, short = false, tone = "light" }: { compact?: boolean; short?: boolean; tone?: "light" | "dark" }) {
  const lang = useSyncExternalStore(noop, currentLang, () => "en" as Lang);
  const dark = tone === "dark";
  return (
    <div
      role="radiogroup"
      aria-label="Language / Ururimi"
      translate="no"
      className={`notranslate grid shrink-0 grid-cols-2 gap-1 rounded-xl p-1 ${dark ? "bg-white/10 ring-1 ring-white/15" : "bg-slate-100 ring-1 ring-slate-200"} ${compact ? "text-xs" : "text-sm"}`}
    >
      {LANGS.map((o) => {
        const on = lang === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            lang={o.value}
            onClick={() => {
              if (!on) setLang(o.value);
            }}
            className={`rounded-lg font-medium transition ${compact ? "px-1.5 py-1.5" : "px-3 py-2"} ${
              on
                ? dark
                  ? "bg-white text-slate-900 shadow-sm"
                  : "bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200"
                : dark
                  ? "text-white/75 hover:text-white"
                  : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {short ? <abbr title={o.label} className="no-underline">{o.short}</abbr> : o.label}
          </button>
        );
      })}
    </div>
  );
}
