"use client";

import { useState } from "react";
import { formatCompactMoney, formatMoney, monthLabel } from "@/lib/format";
import { useCurrency } from "@/components/currency";

export type ChartPoint = { key: string; revenueCents: number; costCents: number; orders: number };

export function RevenueChart({ data }: { data: ChartPoint[] }) {
  const currency = useCurrency();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...data.map((d) => d.revenueCents), 1);
  const gridLines = [1, 0.75, 0.5, 0.25, 0];

  return (
    <div className="relative">
      <div className="absolute inset-0 flex flex-col justify-between">
        {gridLines.map((g) => (
          <div key={g} className="flex items-center gap-2">
            <span className="w-10 shrink-0 text-right text-[11px] text-slate-500">
              {formatCompactMoney(max * g, currency)}
            </span>
            <span className="h-px flex-1 bg-slate-100" />
          </div>
        ))}
      </div>

      <div className="relative ml-12 flex h-56 items-end gap-2 sm:gap-3">
        {data.map((point, index) => {
          const height = (point.revenueCents / max) * 100;
          const active = hover === index;
          return (
            <div
              key={point.key}
              className="group relative flex h-full flex-1 flex-col justify-end"
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
            >
              {active ? (
                <div className="animate-fade-in glass glass-strong absolute bottom-full left-1/2 z-20 mb-2 w-44 -translate-x-1/2 rounded-lg p-3">
                  <p className="text-xs font-medium text-slate-400">
                    {monthLabel(point.key)}
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-900">{formatMoney(point.revenueCents, currency)}</p>
                  <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-500">
                    <p>Cost {formatMoney(point.costCents, currency)}</p>
                    <p>
                      Profit{" "}
                      <span className="font-semibold text-emerald-600">
                        {formatMoney(point.revenueCents - point.costCents, currency)}
                      </span>
                    </p>
                    <p>{point.orders} orders</p>
                  </div>
                </div>
              ) : null}
              {/* One bar per month: profit on top (dark), cost underneath (light); together the revenue. */}
              <div
                className={`relative mx-auto flex w-full max-w-14 flex-col overflow-hidden rounded-t-[4px] transition-opacity ${hover !== null && !active ? "opacity-60" : ""}`}
                style={{ height: `${Math.max(height, 2)}%` }}
              >
                <div className="w-full bg-indigo-600" style={{ flexGrow: Math.max(point.revenueCents - point.costCents, 0) }} />
                <div className="w-full bg-slate-300/80" style={{ flexGrow: Math.max(point.costCents, 0) }} />
              </div>
              <span className="mt-2 text-center text-[11px] text-slate-500">
                {monthLabel(point.key).split(" ")[0]}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MiniSparkline({ data }: { data: number[] }) {
  const max = Math.max(...data, 1);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const width = 100;
  const height = 32;
  const step = width / Math.max(data.length - 1, 1);
  const points = data.map((value, i) => `${i * step},${height - ((value - min) / range) * height}`);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-8 w-full" preserveAspectRatio="none" aria-hidden>
      <defs>
        <linearGradient id="spark" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgb(20 184 166)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="rgb(20 184 166)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`0,${height} ${points.join(" ")} ${width},${height}`} fill="url(#spark)" />
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="rgb(15 118 110)"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

export function ProgressBar({
  value,
  max,
  tone = "indigo",
}: {
  value: number;
  max: number;
  tone?: "indigo" | "emerald" | "amber" | "rose";
}) {
  const pct = Math.min(100, max > 0 ? (value / max) * 100 : 0);
  const tones: Record<string, string> = {
    indigo: "bg-indigo-500",
    emerald: "bg-emerald-500",
    amber: "bg-amber-500",
    rose: "bg-rose-500",
  };
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
      <div
        className={`h-full rounded-full transition-all duration-500 ${tones[tone]}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
