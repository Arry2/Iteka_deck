import { useId } from "react";

/**
 * Side-view illustration of a vehicle, tinted with its colour. Pure SVG, so
 * it's crisp at any size and costs nothing to load.
 */

type Shape = { body: string; windows: string; wheels: number[]; r: number; extra?: string };

const SHAPES: Record<string, Shape> = {
  car: {
    body: "M14 66v-8c0-4 3-7 7-8l22-4 18-14c4-3 8-4 13-4h38c6 0 11 2 15 6l14 13 26 4c6 1 10 5 10 11v4c0 3-2 5-5 5H19c-3 0-5-2-5-5Z",
    windows: "M66 46l14-11c3-2 5-3 9-3h14v14H66Zm42 0V32h10c4 0 7 1 10 4l10 10h-30Z",
    wheels: [52, 148],
    r: 11,
  },
  suv: {
    body: "M12 68V52c0-4 3-7 7-8l18-3 12-15c3-4 7-6 12-6h62c5 0 9 2 12 6l12 15 20 3c5 1 9 5 9 10v14c0 3-2 5-5 5H17c-3 0-5-2-5-5Z",
    windows: "M54 41l9-11c2-2 4-3 7-3h22v14H54Zm44 0V27h22c3 0 5 1 7 3l9 11H98Z",
    wheels: [50, 152],
    r: 12,
  },
  van: {
    body: "M10 70V30c0-6 5-10 11-10h112c5 0 9 2 12 6l22 26 15 4c5 1 8 5 8 10v6c0 3-2 5-5 5H15c-3 0-5-2-5-5Z",
    windows: "M20 30h28v16H20Zm34 0h28v16H54Zm34 0h28v16H88Zm34 0h11c3 0 5 1 7 3l11 13h-29Z",
    wheels: [46, 150],
    r: 12,
  },
  pickup: {
    body: "M10 70V54c0-3 2-6 5-6h70V30c0-5 4-9 9-9h40c5 0 9 2 12 6l13 18 22 4c5 1 9 5 9 10v12c0 3-2 5-5 5H15c-3 0-5-2-5-5Z",
    windows: "M96 44V28h22c3 0 5 1 7 4l9 12H96Z",
    wheels: [44, 150],
    r: 12,
    extra: "M14 48h68",
  },
  truck: {
    body: "M8 70V18c0-3 2-5 5-5h112c3 0 5 2 5 5v52H8Zm126 0V34c0-3 2-5 5-5h26c4 0 7 2 9 5l12 18c1 2 2 4 2 6v12c0 3-2 5-5 5h-49Z",
    windows: "M142 36h20c2 0 4 1 5 3l9 14h-34V36Z",
    wheels: [36, 64, 164],
    r: 11,
    extra: "M20 24h98M20 34h98",
  },
  bus: {
    body: "M8 70V24c0-6 5-10 11-10h150c8 0 14 6 15 14l2 12v30c0 3-2 5-5 5H13c-3 0-5-2-5-5Z",
    windows: "M18 26h22v16H18Zm28 0h22v16H46Zm28 0h22v16H74Zm28 0h22v16h-22Zm28 0h22v16h-22Zm28 0h12c4 0 7 3 8 7l2 9h-22V26Z",
    wheels: [44, 156],
    r: 12,
  },
  equipment: {
    body: "M18 70V42c0-3 2-5 5-5h38l12-20h34v53H18Z",
    windows: "M76 22h26v16H67l9-16Z",
    wheels: [46, 96],
    r: 12,
    extra: "M126 72V8m12 64V8m-12 52h46",
  },
};

const PAINT: Record<string, [string, string]> = {
  white: ["#f8fafc", "#cbd5e1"],
  black: ["#475569", "#0f172a"],
  silver: ["#e2e8f0", "#94a3b8"],
  grey: ["#cbd5e1", "#64748b"],
  gray: ["#cbd5e1", "#64748b"],
  blue: ["#60a5fa", "#1d4ed8"],
  red: ["#f87171", "#b91c1c"],
  green: ["#4ade80", "#15803d"],
  yellow: ["#fde047", "#ca8a04"],
  orange: ["#fdba74", "#ea580c"],
  bronze: ["#fbbf24", "#92400e"],
  gold: ["#fcd34d", "#b45309"],
};

export function VehicleArt({ type, color, className = "" }: { type: string; color?: string | null; className?: string }) {
  const id = useId().replace(/:/g, "");
  const [light, dark] = PAINT[(color ?? "").trim().toLowerCase()] ?? ["#a5b4fc", "#4f46e5"];

  if (type === "motorcycle") {
    return (
      <svg viewBox="0 0 200 90" className={className} aria-hidden>
        <defs>
          <linearGradient id={`m${id}`} x1="0" x2="1">
            <stop offset="0" stopColor={light} />
            <stop offset="1" stopColor={dark} />
          </linearGradient>
        </defs>
        <ellipse cx="100" cy="84" rx="78" ry="4" fill="#0f172a" opacity="0.12" />
        {[52, 148].map((x) => (
          <g key={x}>
            <circle cx={x} cy="66" r="17" fill="#1e293b" />
            <circle cx={x} cy="66" r="8" fill="#cbd5e1" />
          </g>
        ))}
        <path d="M52 66l30-28h34l18 22M82 38l-8-13H60m56 13 14-12h18l10 22m-58-10-6 16h30" fill="none" stroke={`url(#m${id})`} strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M86 32h30c6 0 8 4 6 8H90Z" fill={`url(#m${id})`} />
      </svg>
    );
  }

  const shape = SHAPES[type] ?? SHAPES.car;
  return (
    <svg viewBox="0 0 200 90" className={className} aria-hidden>
      <defs>
        <linearGradient id={`b${id}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={`w${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#e0f2fe" />
          <stop offset="1" stopColor="#7dd3fc" />
        </linearGradient>
      </defs>
      <ellipse cx="100" cy="84" rx="88" ry="4.5" fill="#0f172a" opacity="0.13" />
      <path d={shape.body} fill={`url(#b${id})`} stroke="#0f172a" strokeOpacity="0.18" strokeWidth="1.2" />
      {shape.extra ? <path d={shape.extra} fill="none" stroke="#0f172a" strokeOpacity="0.18" strokeWidth="2" strokeLinecap="round" /> : null}
      <path d={shape.windows} fill={`url(#w${id})`} opacity="0.9" />
      {/* glass highlight */}
      <path d={shape.body} fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.5" strokeDasharray="60 400" />
      {shape.wheels.map((x) => (
        <g key={x}>
          <circle cx={x} cy={72} r={shape.r} fill="#1e293b" />
          <circle cx={x} cy={72} r={shape.r * 0.48} fill="#cbd5e1" />
          <circle cx={x} cy={72} r={shape.r * 0.16} fill="#475569" />
        </g>
      ))}
    </svg>
  );
}

export const VEHICLE_TYPE_LABELS: Record<string, string> = {
  car: "Car",
  suv: "SUV",
  van: "Van",
  pickup: "Pickup",
  truck: "Truck",
  bus: "Bus",
  motorcycle: "Motorbike",
  equipment: "Equipment",
};
