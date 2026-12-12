import "server-only";

import { and, eq, gt, inArray, lt, ne } from "drizzle-orm";
import { bookings, vehicles } from "@/db/schema";
import type { Executor } from "@/db/crud";
import { ApiError, boundedInt, optionalString, parseMoney, requireString, toInt } from "@/lib/api-helpers";
import { effectiveCents, parseSaleFields } from "@/lib/pricing";
import { formatDate } from "@/lib/format";

/**
 * Fleet & bookings domain rules: validation, pricing and the double-booking
 * guard. Routes stay thin and every query is tenant-scoped.
 */

export const VEHICLE_TYPES = ["car", "suv", "van", "pickup", "truck", "bus", "motorcycle", "equipment"] as const;
export const VEHICLE_STATUSES = ["available", "maintenance", "retired"] as const;
export const BOOKING_STATUSES = ["request", "confirmed", "active", "completed", "cancelled"] as const;
// "partial" = some paid, balance still due. "deposit" is kept for bookings saved before 2.10.
export const PAYMENT_STATUSES = ["unpaid", "partial", "deposit", "paid", "refunded"] as const;
/** Bookings in these states hold the vehicle. */
export const HOLDING_STATUSES = ["request", "confirmed", "active"] as const;

export type BookingStatus = (typeof BOOKING_STATUSES)[number];

/** Allowed status moves — anything else is refused. */
const TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  request: ["confirmed", "cancelled"],
  confirmed: ["active", "cancelled", "request"],
  // "confirmed" undoes a hire started by mistake; "active" re-opens a return
  // recorded by mistake (owners/admins only, and only before an invoice exists).
  active: ["completed", "confirmed"],
  completed: ["active"],
  cancelled: ["confirmed"],
};

export function assertTransition(from: string, to: string) {
  const allowed = TRANSITIONS[from as BookingStatus] ?? [];
  if (from !== to && !allowed.includes(to as BookingStatus)) {
    throw new ApiError(`A ${from} booking can't be moved to ${to}.`, 409, "invalid_transition");
  }
}

function pick<T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]): T[number] {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T[number]) : fallback;
}

export type VehicleBody = Record<string, unknown>;

export function parseVehicleInput(body: VehicleBody) {
  const dailyRateCents = parseMoney(body.dailyRate);
  const year = body.year ? boundedInt(body.year, { min: 1950, max: new Date().getFullYear() + 1 }) : null;
  return {
    name: requireString(body.name, "Vehicle name", 120),
    type: pick(body.type, VEHICLE_TYPES, "car"),
    plate: requireString(body.plate, "Plate / ID number", 30).toUpperCase(),
    make: optionalString(body.make, 60),
    model: optionalString(body.model, 60),
    year,
    seats: body.seats ? boundedInt(body.seats, { min: 1, max: 100 }) : null,
    capacityKg: body.capacityKg ? boundedInt(body.capacityKg, { min: 1, max: 100_000 }) : null,
    transmission: optionalString(body.transmission, 20),
    fuel: optionalString(body.fuel, 20),
    color: optionalString(body.color, 30),
    dailyRateCents,
    ...(() => {
      const sale = parseSaleFields({ salePrice: body.saleDailyRate, saleEndsAt: body.saleEndsAt }, dailyRateCents, "online daily");
      return {
        ...(sale.salePriceCents !== undefined ? { saleDailyRateCents: sale.salePriceCents } : {}),
        ...(sale.saleEndsAt !== undefined ? { saleEndsAt: sale.saleEndsAt } : {}),
      };
    })(),
    driverDailyCents: parseMoney(body.driverDaily),
    depositCents: parseMoney(body.deposit),
    status: pick(body.status, VEHICLE_STATUSES, "available"),
    shopPublished: body.shopPublished === undefined ? true : Boolean(body.shopPublished),
    description: optionalString(body.description, 2000),
    notes: optionalString(body.notes, 1000),
  };
}

export const DAY = 86_400_000;

/**
 * Pick-up / return from a form. `pastGraceMs` is how far back a pick-up may be:
 * 1 hour on the website (a customer filling the form slowly), 24 hours for staff
 * (recording a walk-in a little late), unlimited only where noted.
 */
export function parseRange(startRaw: unknown, endRaw: unknown, { allowPast = true, pastGraceMs = Infinity } = {}) {
  const start = new Date(String(startRaw ?? ""));
  const end = new Date(String(endRaw ?? ""));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new ApiError("Choose a pick-up and a return date.", 422, "validation");
  }
  if (end.getTime() <= start.getTime()) {
    throw new ApiError("The return must be after the pick-up.", 422, "validation");
  }
  if (end.getTime() - start.getTime() > 366 * DAY) {
    throw new ApiError("Bookings can be at most one year long.", 422, "validation");
  }
  if (start.getUTCFullYear() < 2000 || end.getTime() > Date.now() + 2 * 366 * DAY) {
    throw new ApiError("Those dates are out of range.", 422, "validation");
  }
  const grace = allowPast ? pastGraceMs : 60 * 60 * 1000;
  if (start.getTime() < Date.now() - grace) {
    throw new ApiError("The pick-up time is in the past. Choose a time from now on.", 422, "validation");
  }
  if (!allowPast && start.getTime() > Date.now() + 366 * DAY) {
    throw new ApiError("Bookings open up to one year ahead.", 422, "validation");
  }
  return { start, end };
}

/** Rental days: every started 24 hours counts as a day (minimum one). */
export function rentalDays(start: Date, end: Date) {
  return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / DAY));
}

export function quoteBooking(
  vehicle: { dailyRateCents: number; driverDailyCents: number; depositCents: number },
  start: Date,
  end: Date,
  withDriver: boolean,
  discountCents = 0,
) {
  const days = rentalDays(start, end);
  const base = days * vehicle.dailyRateCents;
  const driverCents = withDriver ? days * vehicle.driverDailyCents : 0;
  const discount = Math.min(Math.max(0, discountCents), base + driverCents);
  return {
    days,
    dailyRateCents: vehicle.dailyRateCents,
    driverCents,
    discountCents: discount,
    totalCents: base + driverCents - discount,
    depositCents: vehicle.depositCents,
  };
}

/**
 * Locks the vehicle row (so two requests can't book it at once), checks it
 * belongs to the organisation and can be hired, and refuses overlapping
 * bookings. Must run inside a transaction.
 */
export async function lockAvailableVehicle(
  tx: Executor,
  orgId: number,
  vehicleId: number,
  start: Date,
  end: Date,
  excludeBookingId?: number,
) {
  const [vehicle] = await tx
    .select()
    .from(vehicles)
    .where(and(eq(vehicles.id, vehicleId), eq(vehicles.organizationId, orgId)))
    .limit(1)
    .for("update");
  if (!vehicle) throw new ApiError("That vehicle no longer exists.", 404, "not_found");
  if (vehicle.status !== "available") {
    throw new ApiError(`${vehicle.name} is ${vehicle.status === "maintenance" ? "in maintenance" : "retired"} and can't be booked.`, 409, "unavailable");
  }
  const conflicts = await findConflicts(tx, orgId, vehicleId, start, end, excludeBookingId);
  if (conflicts.length) {
    const c = conflicts[0];
    throw new ApiError(
      `${vehicle.name} is already booked (${c.reference}, ${formatDate(c.startAt)} → ${formatDate(c.endAt)}). Choose other dates or another vehicle.`,
      409,
      "double_booking",
    );
  }
  return vehicle;
}

export async function findConflicts(
  exec: Executor,
  orgId: number,
  vehicleId: number,
  start: Date,
  end: Date,
  excludeBookingId?: number,
) {
  const conditions = [
    eq(bookings.organizationId, orgId),
    eq(bookings.vehicleId, vehicleId),
    inArray(bookings.status, [...HOLDING_STATUSES]),
    lt(bookings.startAt, end),
    gt(bookings.endAt, start),
  ];
  if (excludeBookingId) conditions.push(ne(bookings.id, excludeBookingId));
  return exec
    .select({ id: bookings.id, reference: bookings.reference, startAt: bookings.startAt, endAt: bookings.endAt })
    .from(bookings)
    .where(and(...conditions))
    .limit(5);
}

export function pickBookingStatus(value: unknown, fallback: BookingStatus = "confirmed") {
  return pick(value, BOOKING_STATUSES, fallback);
}
export function pickPaymentStatus(value: unknown, fallback: (typeof PAYMENT_STATUSES)[number] = "unpaid") {
  return pick(value, PAYMENT_STATUSES, fallback);
}

/** The vehicle as priced online (promotional daily rate applied while it runs). */
export function onlinePriced<T extends { dailyRateCents: number; saleDailyRateCents: number | null; saleEndsAt: Date | null }>(vehicle: T): T {
  return { ...vehicle, dailyRateCents: effectiveCents(vehicle.dailyRateCents, vehicle.saleDailyRateCents, vehicle.saleEndsAt) };
}

/** Ids to try, in order: ?vehicleIds=1,2,3 (identical cars listed once) or ?vehicleId=1. */
export function candidateIds(list: unknown, single: unknown) {
  const ids = String(list ?? "")
    .split(",")
    .map((x) => toInt(x.trim(), 0))
    .filter((x) => x > 0);
  const one = toInt(single, 0);
  return Array.from(new Set(ids.length ? ids : one ? [one] : [])).slice(0, 25);
}

