/** Shared Tailwind class tokens (safe to import from server and client components). */
export const btn = {
  /** Main action on a page or dialog: solid teal. */
  primary:
    "inline-flex min-h-9 py-1.5 items-center justify-center gap-2 rounded-lg bg-[var(--accent,#0f766e)] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-strong,#115e59)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent,#0f766e)] disabled:cursor-not-allowed disabled:opacity-50 dark-on-accent",
  /** Same as primary (kept for older call sites). */
  accent:
    "inline-flex min-h-9 py-1.5 items-center justify-center gap-2 rounded-lg bg-[var(--accent,#0f766e)] px-3.5 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-strong,#115e59)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent,#0f766e)] disabled:cursor-not-allowed disabled:opacity-50 dark-on-accent",
  ghost:
    "inline-flex min-h-9 py-1.5 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50",
  /** Secondary action: white with a hairline border. */
  outline:
    "inline-flex min-h-9 py-1.5 items-center justify-center gap-2 rounded-lg border border-slate-300/80 bg-white px-3.5 text-sm font-medium text-slate-800 transition-colors hover:border-slate-400/70 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50",
  danger:
    "inline-flex min-h-9 py-1.5 items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white px-3 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50",
  /** Solid red, for the final "yes, delete" button. */
  dangerSolid:
    "inline-flex min-h-9 py-1.5 items-center justify-center gap-2 rounded-lg bg-rose-600 px-3.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50",
  tiny: "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900",
  tinyDanger: "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-rose-600 transition-colors hover:bg-rose-50 hover:text-rose-700",
};

export const inputClass =
  "w-full rounded-lg border border-slate-300/80 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition-colors placeholder:text-slate-400 hover:border-slate-400/70 focus:border-[var(--accent,#0f766e)] focus:ring-3 focus:ring-[color-mix(in_oklab,var(--accent,#0f766e)_18%,transparent)] disabled:bg-slate-50 disabled:text-slate-400";
