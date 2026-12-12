import type { ReactNode } from "react";

/**
 * Line icons for the staff app (24×24, 1.6 stroke, current colour).
 * Used in place of emoji, so the interface reads the same on every phone and computer.
 */
const PATHS: Record<string, ReactNode> = {
  box: (
    <>
      <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5v-9Z" />
      <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" />
    </>
  ),
  receipt: (
    <>
      <path d="M6 3h12v18l-2.5-1.5L13 21l-2.5-1.5L8 21l-2-1.2V3Z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5" />
      <path d="M15.5 5.3a3.5 3.5 0 0 1 0 6.4M18 14.8c1.9.8 3.2 2.6 3.5 5.2" />
    </>
  ),
  truck: (
    <>
      <path d="M2.5 6.5h11v10h-11zM13.5 10h4l3 3.5v3h-7" />
      <circle cx="7" cy="17.5" r="1.8" />
      <circle cx="17" cy="17.5" r="1.8" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  list: <path d="M8.5 6.5h12M8.5 12h12M8.5 17.5h12M4 6.5h.01M4 12h.01M4 17.5h.01" />,
  shop: (
    <>
      <path d="M4 9.5 5.5 4h13L20 9.5M4 9.5h16M4 9.5v10.5h16V9.5" />
      <path d="M9.5 20v-5.5h5V20" />
    </>
  ),
  cart: (
    <>
      <path d="M3 4h2.5l2.2 11h10.6l2-8H6.6" />
      <circle cx="9.5" cy="19" r="1.4" />
      <circle cx="17" cy="19" r="1.4" />
    </>
  ),
  car: (
    <>
      <path d="M4 15.5V12l2-5h12l2 5v3.5M4 15.5h16v3H4z" />
      <circle cx="8" cy="15.5" r=".5" />
      <circle cx="16" cy="15.5" r=".5" />
    </>
  ),
  card: (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="2" />
      <path d="M3 10h18M7 15h3" />
    </>
  ),
  bank: <path d="M3 9.5 12 4l9 5.5M5 10v7.5M9.5 10v7.5M14.5 10v7.5M19 10v7.5M3 20h18" />,
  phone: (
    <>
      <rect x="7" y="2.5" width="10" height="19" rx="2.2" />
      <path d="M11 18h2" />
    </>
  ),
  money: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="1.5" />
      <circle cx="12" cy="12" r="2.5" />
      <path d="M6 9.5v5M18 9.5v5" />
    </>
  ),
  inbox: (
    <>
      <path d="M3.5 13.5 6 5h12l2.5 8.5v5h-17v-5Z" />
      <path d="M3.5 13.5H9l1 2h4l1-2h5.5" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="10.5" width="15" height="10" rx="2" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6L12 3Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  gift: (
    <>
      <rect x="3.5" y="8" width="17" height="4" rx="1" />
      <path d="M5 12v8.5h14V12M12 8v12.5M12 8C10.5 4.5 7 4.5 7 6.5S10 8 12 8Zm0 0c1.5-3.5 5-3.5 5-1.5S14 8 12 8Z" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3.5 2.5 20h19L12 3.5Z" />
      <path d="M12 10v4.5M12 17.2h.01" />
    </>
  ),
  check: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8.5 12.2 2.4 2.4 4.6-4.8" />
    </>
  ),
  spark: <path d="M11 3.5 12.7 8l4.5 1.7-4.5 1.8L11 16l-1.8-4.5L4.8 9.7 9.2 8 11 3.5Zm7 10 .9 2.2 2.1.8-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.8.9-2.2Z" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </>
  ),
  moon: <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z" />,
  monitor: (
    <>
      <rect x="3" y="4" width="18" height="12.5" rx="1.8" />
      <path d="M9 20.5h6M12 16.5v4" />
    </>
  ),
  bell: (
    <>
      <path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 2h-15l1.5-2Z" />
      <path d="M10 20.5a2 2 0 0 0 4 0" />
    </>
  ),
  building: (
    <>
      <path d="M4.5 21V5l8-2v18M12.5 8l7 2.5V21M3 21h18" />
      <path d="M8 8.5h1M8 12h1M8 15.5h1M15.5 13h1M15.5 16.5h1" />
    </>
  ),
  calculator: (
    <>
      <rect x="5" y="2.5" width="14" height="19" rx="2" />
      <path d="M8 6.5h8v3H8zM8.5 13h.01M12 13h.01M15.5 13h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.5 2.5 3.5 5.3 3.5 8.5s-1 6-3.5 8.5c-2.5-2.5-3.5-5.3-3.5-8.5S9.5 6 12 3.5Z" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4" />
      <path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l2 2" />
    </>
  ),
  chat: <path d="M4 5.5h16v10.5H10l-5 4v-4H4V5.5Z" />,
  star: <path d="m12 3.5 2.6 5.5 6 .7-4.5 4.1 1.2 6L12 16.9l-5.3 2.9 1.2-6-4.5-4.1 6-.7L12 3.5Z" />,
  wallet: (
    <>
      <path d="M4 7.5h15.5v12H4a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 4 4.5h12.5v3" />
      <path d="M16 13.5h1.5" />
    </>
  ),
};

export type IconName = keyof typeof PATHS;

/** Emoji used in older code → the matching line icon. */
const FROM_EMOJI: Record<string, IconName> = {
  "📦": "box", "🧾": "receipt", "🔍": "search", "👥": "users", "🚚": "truck", "🗓️": "calendar", "📅": "calendar", "📋": "list",
  "🛍️": "shop", "🛒": "cart", "🚗": "car", "💳": "card", "🏦": "bank", "📱": "phone", "💰": "money", "📬": "inbox", "📭": "inbox",
  "🔒": "lock", "🔐": "shield", "🎁": "gift", "⚠️": "alert", "🚨": "alert", "✅": "check", "✨": "spark", "🏢": "building",
  "🧮": "calculator", "🌐": "globe", "🔑": "key", "💬": "chat", "🔔": "bell",
};

export function iconFor(nameOrEmoji: string): IconName | null {
  if (nameOrEmoji in PATHS) return nameOrEmoji as IconName;
  return FROM_EMOJI[nameOrEmoji] ?? null;
}

export function UiIcon({ name, className = "size-5" }: { name: IconName | string; className?: string }) {
  const key = iconFor(name);
  if (!key) return null;
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {PATHS[key]}
    </svg>
  );
}
