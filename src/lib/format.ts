/** Currencies an organisation can choose (ISO 4217). */
export const CURRENCIES = ["USD", "EUR", "GBP", "RWF", "KES", "UGX", "TZS", "NGN", "GHS", "ZAR", "XOF", "AED", "JPY", "BRL"] as const;

/** Currencies that are conventionally shown without minor units. */
const ZERO_DECIMAL = new Set(["RWF", "UGX", "JPY", "XOF", "TZS"]);

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string, compact = false) {
  const key = `${currency}:${compact}`;
  let f = formatters.get(key);
  if (!f) {
    const zero = ZERO_DECIMAL.has(currency);
    try {
      f = new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
        notation: compact ? "compact" : "standard",
        minimumFractionDigits: compact || zero ? 0 : 2,
        maximumFractionDigits: compact ? 1 : zero ? 0 : 2,
      });
    } catch {
      f = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
    }
    formatters.set(key, f);
  }
  return f;
}

/** Amounts are stored as integer minor units (cents) in every currency. */
export function formatMoney(cents: number | null | undefined, currency = "USD") {
  return formatter(currency).format((cents ?? 0) / 100);
}

export function formatCompactMoney(cents: number | null | undefined, currency = "USD") {
  return formatter(currency, true).format((cents ?? 0) / 100);
}

export function parseMoneyToCents(input: string | number | null | undefined) {
  if (input === null || input === undefined) return 0;
  const raw = String(input).replace(/[^0-9.-]/g, "");
  if (!raw) return 0;
  const value = Number.parseFloat(raw);
  if (Number.isNaN(value)) return 0;
  return Math.round(value * 100);
}

export function centsToInput(cents: number | null | undefined) {
  return ((cents ?? 0) / 100).toFixed(2);
}

/**
 * Every date and time is shown in ONE business time zone, on the server and in
 * the browser alike. Formatting in "whatever zone this machine is in" made the
 * server (often UTC) and a browser in Kigali render different text, which
 * React reports as a hydration error. Set NEXT_PUBLIC_APP_TIME_ZONE to change it.
 */
function resolveZone(zone: string | undefined) {
  const candidate = zone?.trim() || "Africa/Kigali";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
}
export const APP_TIME_ZONE = resolveZone(process.env.NEXT_PUBLIC_APP_TIME_ZONE);

const DATE_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: APP_TIME_ZONE });
const DATETIME_FMT = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: APP_TIME_ZONE });
const PARTS_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  weekday: "short",
  hourCycle: "h23",
});

const toDate = (date: Date | string | number) => (date instanceof Date ? date : new Date(date));

export function formatDate(date: Date | string | null | undefined) {
  if (!date) return "—";
  return DATE_FMT.format(toDate(date));
}

export function formatDateTime(date: Date | string | null | undefined) {
  if (!date) return "—";
  return DATETIME_FMT.format(toDate(date));
}

/** Formats with custom options, always in the business time zone. */
export function formatZoned(date: Date | string | number, options: Intl.DateTimeFormatOptions, locale = "en-GB") {
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: APP_TIME_ZONE }).format(toDate(date));
}

/** Numbers with a fixed locale, so "1,234" never becomes "1 234" in some browsers. */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions) {
  return value.toLocaleString("en-US", options);
}

export type ZonedParts = { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number };
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The wall-clock reading of an instant in the business time zone. */
export function zonedParts(ms: number): ZonedParts {
  const map: Record<string, string> = {};
  for (const p of PARTS_FMT.formatToParts(new Date(ms))) map[p.type] = p.value;
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: WEEKDAYS.indexOf(map.weekday),
  };
}

/** The instant for a wall-clock time in the business time zone (handles DST). */
export function zonedTimeToMs(year: number, month: number, day: number, hour = 0, minute = 0) {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  let ms = guess;
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(ms);
    const shown = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    ms += guess - shown;
  }
  return ms;
}

/** Midnight (business time zone) of the day containing `ms`. */
export function startOfZonedDay(ms: number) {
  const p = zonedParts(ms);
  return zonedTimeToMs(p.year, p.month, p.day);
}

/** Midnight on the 1st of the month containing `ms`. */
export function startOfZonedMonth(ms: number) {
  const p = zonedParts(ms);
  return zonedTimeToMs(p.year, p.month, 1);
}

/** `<input type="datetime-local">` value for an instant, in the business time zone. */
export function toZonedInput(date: Date | string | number) {
  const p = zonedParts(toDate(date).getTime());
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** Reads a datetime-local value as business-time-zone wall time → ISO string. */
export function fromZonedInput(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!m) return new Date(Number.NaN);
  return new Date(zonedTimeToMs(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])));
}

export function monthKey(date: Date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, (m ?? 1) - 1, 1)).toLocaleDateString("en-US", {
    month: "short",
    year: "2-digit",
  });
}

export function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function statusTone(status: string) {
  switch (status) {
    case "paid":
    case "received":
    case "active":
    case "succeeded":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "pending":
    case "pending_review":
    case "partial":
    case "ordered":
    case "trialing":
      return "bg-amber-50 text-amber-700 ring-amber-200";
    case "refunded":
    case "rejected":
    case "failed":
    case "cancelled":
    case "canceled":
    case "past_due":
      return "bg-rose-50 text-rose-700 ring-rose-200";
    default:
      return "bg-slate-100 text-slate-600 ring-slate-200";
  }
}

export function titleize(value: string) {
  return value.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** End of today (23:59:59.999) in the company's time zone. */
export function endOfZonedToday(now = Date.now()) {
  return startOfZonedDay(now) + 86400000 - 1;
}

/**
 * A plain date from a date picker ("2026-12-10") means the whole of that day,
 * company time: this returns the last millisecond of it. Other values are parsed as given.
 */
export function endOfDateInput(value: string) {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!day) return new Date(value);
  return new Date(zonedTimeToMs(Number(day[1]), Number(day[2]), Number(day[3]), 23, 59) + 59_999);
}

/** "YYYY-MM-DDTHH:mm" for a datetime picker's min/max, company time, offset from now. */
export function zonedInputFromNow(offsetMs = 0) {
  return toZonedInput(Date.now() + offsetMs);
}

/** "YYYY-MM-DD" for a date picker's min/max, company time, offset in days from today. */
export function zonedDateFromToday(offsetDays = 0) {
  return toZonedInput(Date.now() + offsetDays * 86400000).slice(0, 10);
}
