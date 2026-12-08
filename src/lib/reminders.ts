import "server-only";

import { and, asc, eq, gt, isNull, lt, lte } from "drizzle-orm";
import { db } from "@/db";
import { bookings, shopCustomers, vehicles } from "@/db/schema";
import { updateWhere } from "@/db/crud";
import { APP_TIME_ZONE, formatMoney } from "@/lib/format";
import { emailParts, sendCompanyEmail } from "@/lib/notifications";
import { companyBrand, notifyCustomer, notifyStaff } from "@/lib/notify";

/**
 * Fleet deadlines. Runs from Vercel Cron (daily) and, on a normal server,
 * every hour in-process. Each reminder is "claimed" with a conditional update
 * before anything is sent, so two runs at once never send the same one twice.
 *
 *  - pick-up within the next 36 h (confirmed)      → customer: email + in-app; staff: in-app
 *  - return due within the next 36 h (on hire)     → customer: email + in-app; staff: in-app
 *  - overdue (on hire, past the return time)       → customer: email + in-app; staff: in-app + email
 */
const WINDOW_MS = 36 * 60 * 60_000;
const BATCH = 300;

type Kind = "pickup" | "return" | "overdue";
type Row = { booking: typeof bookings.$inferSelect; vehicle: string; shopperEmail: string | null };

const kindColumn = { pickup: bookings.pickupReminderAt, return: bookings.returnReminderAt, overdue: bookings.overdueAlertAt } as const;
const kindField = { pickup: "pickupReminderAt", return: "returnReminderAt", overdue: "overdueAlertAt" } as const;

/** Time in the company's region, e.g. "Sat 5 Dec, 09:00". */
function when(date: Date) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: APP_TIME_ZONE }).format(date);
}

async function due(kind: Kind, now: Date): Promise<Row[]> {
  const soon = new Date(now.getTime() + WINDOW_MS);
  const where =
    kind === "pickup"
      ? and(eq(bookings.status, "confirmed"), gt(bookings.startAt, now), lte(bookings.startAt, soon), isNull(bookings.pickupReminderAt))
      : kind === "return"
        ? and(eq(bookings.status, "active"), gt(bookings.endAt, now), lte(bookings.endAt, soon), isNull(bookings.returnReminderAt))
        : and(eq(bookings.status, "active"), lt(bookings.endAt, now), isNull(bookings.overdueAlertAt));
  return db
    .select({ booking: bookings, vehicle: vehicles.name, shopperEmail: shopCustomers.email })
    .from(bookings)
    .innerJoin(vehicles, eq(vehicles.id, bookings.vehicleId))
    .leftJoin(shopCustomers, eq(shopCustomers.id, bookings.shopCustomerId))
    .where(where)
    .orderBy(asc(bookings.startAt))
    .limit(BATCH);
}

const COPY: Record<Kind, (r: Row) => { customerTitle: string; customerBody: string; staffTitle: string; staffBody: string }> = {
  pickup: ({ booking: b, vehicle }) => ({
    customerTitle: `Pick-up reminder — ${vehicle}`,
    customerBody: `Your hire ${b.reference} starts ${when(b.startAt)}${b.pickupLocation ? ` at ${b.pickupLocation}` : ""}. Bring your driving licence and ID.`,
    staffTitle: `Pick-up ${when(b.startAt)}: ${vehicle}`,
    staffBody: `${b.customerName}${b.customerPhone ? ` (${b.customerPhone})` : ""} · ${b.reference}${b.withDriver ? " · with driver" : ""}`,
  }),
  return: ({ booking: b, vehicle }) => ({
    customerTitle: `Return due ${when(b.endAt)} — ${vehicle}`,
    customerBody: `Please return the vehicle for hire ${b.reference} by ${when(b.endAt)}${b.dropoffLocation ? ` at ${b.dropoffLocation}` : ""}. Need longer? Contact us before then.`,
    staffTitle: `Return due ${when(b.endAt)}: ${vehicle}`,
    staffBody: `${b.customerName}${b.customerPhone ? ` (${b.customerPhone})` : ""} · ${b.reference}`,
  }),
  overdue: ({ booking: b, vehicle }) => ({
    customerTitle: `Overdue — please return ${vehicle}`,
    customerBody: `Hire ${b.reference} was due back ${when(b.endAt)}. Please return the vehicle or contact us now; extra days may be charged.`,
    staffTitle: `OVERDUE: ${vehicle} (${b.reference})`,
    staffBody: `${b.customerName}${b.customerPhone ? ` · call ${b.customerPhone}` : ""} · was due ${when(b.endAt)}`,
  }),
};

export async function runReminders(now = new Date()) {
  const sent = { pickup: 0, return: 0, overdue: 0 };
  const brands = new Map<number, Awaited<ReturnType<typeof companyBrand>>>();
  const brandOf = async (orgId: number) => {
    if (!brands.has(orgId)) brands.set(orgId, await companyBrand(orgId));
    return brands.get(orgId);
  };

  for (const kind of ["overdue", "return", "pickup"] as const) {
    for (const row of await due(kind, now)) {
      const b = row.booking;
      // Claim it first — whoever flips the column sends the reminder.
      const claimed = await updateWhere(bookings, { [kindField[kind]]: now }, and(eq(bookings.id, b.id), isNull(kindColumn[kind])));
      if (!claimed) continue;
      sent[kind]++;
      const brand = await brandOf(b.organizationId);
      if (!brand) continue;
      const copy = COPY[kind](row);
      const accountLink = `/shop/${brand.slug}/account?tab=bookings`;

      await notifyCustomer(b.organizationId, b.shopCustomerId, { kind: `${kind}_reminder`, title: copy.customerTitle, body: copy.customerBody, link: accountLink });
      const email = row.shopperEmail ?? b.customerEmail;
      if (email) {
        await sendCompanyEmail({
          organizationId: b.organizationId,
          companyName: brand.name,
          brandColor: brand.color,
          to: email,
          toName: b.customerName,
          subject: `${brand.name}: ${copy.customerTitle}`,
          heading: copy.customerTitle,
          template: kind === "overdue" ? "overdue_alert" : kind === "pickup" ? "pickup_reminder" : "return_reminder",
          bodyHtml:
            emailParts.p(copy.customerBody) +
            emailParts.rows([
              ["Booking", b.reference],
              ["Vehicle", row.vehicle],
              ["Pick-up", when(b.startAt)],
              ["Return", when(b.endAt)],
              ["Total", formatMoney(b.totalCents, brand.currency)],
            ]) +
            (b.shopCustomerId ? emailParts.button("View my booking", `${brand.accountUrl}?tab=bookings`, brand.color ?? undefined) : ""),
          text: `${copy.customerTitle}\n${copy.customerBody}\nBooking ${b.reference} · ${row.vehicle}`,
        });
      }
      await notifyStaff(
        b.organizationId,
        "bookings",
        { kind: `${kind}_reminder`, title: copy.staffTitle, body: copy.staffBody, link: "/dashboard/bookings" },
        kind === "overdue" ? { email: { subject: copy.staffTitle, lines: [copy.staffBody], template: "overdue_alert" } } : {},
      );
    }
  }
  // Part-paid orders and hires: a reminder every 3 days until the balance is paid.
  try {
    const { remindBalances } = await import("@/lib/balances");
    await remindBalances(now);
  } catch (error) {
    console.error("[reminders] balances", error);
  }
  // Plans the platform owner gifted for a limited time end here too.
  try {
    const { expireGifts } = await import("@/lib/owner-actions");
    await expireGifts(now);
  } catch (error) {
    console.error("[reminders] gifts", error);
  }
  return sent;
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Hourly reminders inside a long-running server (not on Vercel, which uses Cron). */
export function startReminderLoop() {
  if (timer || process.env.VERCEL || process.env.REMINDERS === "off") return;
  const tick = async () => {
    try {
      // The server may not have handled a request yet: make sure tables exist first.
      const { ensureSchema } = await import("@/db/bootstrap");
      await ensureSchema();
      await runReminders();
    } catch (error) {
      console.error("[reminders]", error);
    }
  };
  setTimeout(() => void tick(), 60_000).unref?.();
  timer = setInterval(() => void tick(), 60 * 60_000);
  timer.unref?.();
}
