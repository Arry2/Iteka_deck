"use client";

import { UiIcon } from "@/components/icons";
import { useSyncExternalStore } from "react";
import { applyTheme, currentTheme, type Theme } from "@/lib/theme";

const OPTIONS: { value: Theme; label: string; icon: string }[] = [
  { value: "light", label: "Light", icon: "sun" },
  { value: "dark", label: "Dark", icon: "moon" },
  { value: "system", label: "Match device", icon: "monitor" },
];

function subscribe(onChange: () => void) {
  window.addEventListener("itk-theme", onChange);
  return () => window.removeEventListener("itk-theme", onChange);
}

/** Light / Dark / Match device. `compact` is the small version for the settings (gear) menu. */
export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const theme = useSyncExternalStore(
    subscribe,
    currentTheme,
    () => "light" as Theme,
  );

  return (
    <div
      role="radiogroup"
      aria-label="Appearance"
      className={`grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 ring-1 ring-slate-200 ${compact ? "text-xs" : "text-sm"}`}
    >
      {OPTIONS.map((o) => {
        const on = theme === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => {
              applyTheme(o.value);
            }}
            className={`flex items-center justify-center gap-1.5 rounded-lg font-medium transition ${compact ? "px-1.5 py-1.5" : "px-3 py-2"} ${
              on
                ? "bg-white text-indigo-700 shadow-sm ring-1 ring-slate-200"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <UiIcon name={o.icon} className="size-4" />
            <span className={compact ? "truncate" : ""}>
              {compact && o.value === "system" ? "Auto" : o.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
