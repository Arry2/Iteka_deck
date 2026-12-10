import { LogoMark } from "@/components/logo";
/**
 * Liquid-glass building blocks: the animated background, the gooey loader and
 * the liquid-filling logo. Server-safe (no hooks).
 */

/** Slowly drifting colour fields behind glass surfaces. Render once per page shell. */
export function LiquidBackground() {
  return (
    <div className="liquid-bg" aria-hidden>
      <span />
      <span />
      <span />
    </div>
  );
}

/** Metaball loader — blobs that merge and split like liquid. */
export function LiquidLoader({ size = 96, label }: { size?: number; label?: string }) {
  return (
    <div className="flex flex-col items-center gap-4" role="status" aria-live="polite">
      <svg width="0" height="0" className="absolute" aria-hidden>
        <defs>
          <filter id="itekadeck-goo">
            <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="blur" />
            <feColorMatrix in="blur" mode="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -9" result="goo" />
            <feComposite in="SourceGraphic" in2="goo" operator="atop" />
          </filter>
        </defs>
      </svg>
      <div className="goo relative" style={{ width: size, height: size }} aria-hidden>
        <span className="goo-dot" />
        <span className="goo-dot" />
        <span className="goo-dot" />
        <span className="goo-dot" />
      </div>
      {label ? <span className="text-sm font-medium text-slate-500">{label}</span> : <span className="sr-only">Loading</span>}
    </div>
  );
}

/** The Itekadeck logo badge with liquid rising and falling inside it. */
export function LiquidLogo({ size = 56 }: { size?: number }) {
  return (
    <span
      className="liquid-fill flex items-center justify-center rounded-2xl text-white shadow-xl shadow-indigo-600/30 ring-1 ring-white/20"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <LogoMark size={size} className="relative z-10" />
    </span>
  );
}
