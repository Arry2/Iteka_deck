import { NextResponse } from "next/server";
import { paymentState } from "@/lib/balances";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers, orderPayments } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import { ApiError, auth, jsonError, logActivity, optionalString, parseMoney, readJson, reference, requireOrg, requirePermission, requireString, toInt } from "@/lib/api-helpers";
import { resolveCustomerId } from "@/lib/documents";
import { DAY, lockAvailableVehicle, parseRange, pickBookingStatus, pickPaymentStatus, quoteBooking } from "@/lib/fleet";
import { formatMoney } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const url = new URL(request.url);
    const from = new Date(url.searchParams.get("from") ?? Date.now() - 90 * 86400000);
    const to = new Date(url.searchParams.get("to") ?? Date.now() + 120 * 86400000);
    const rows = await db
      .select()
      .from(bookings)
      .where(
        and(
          eq(bookings.organizationId, orgId),
          lte(bookings.startAt, Number.isNaN(to.getTime()) ? new Date() : to),
          gte(bookings.endAt, Number.isNaN(from.getTime()) ? new Date() : from),
        ),
      )
      .orderBy(desc(bookings.startAt))
      .limit(800);
    return NextResponse.json({ bookings: rows });
  } catch (error) {
    return jsonError(error);
  }
}

type BookingBody = Record<string, unknown>;

/** Amount received at booking time. "Paid in full" with no amount typed means the whole total. */
function paidNow(body: { paid?: unknown; paymentStatus?: unknown }, totalCents: number) {
  const typed = parseMoney(body.paid);
  if (!typed && body.paymentStatus === "paid") return totalCents;
  return Math.min(typed, totalCents);
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "bookings.write");
    const body = await readJson<BookingBody>(request);
    const status = pickBookingStatus(body.status, "confirmed");
    // A vehicle that's already out (or back) can be written up late — up to 90 days.
    // A booking still to happen can't start in the past (24 hours' leeway for today's walk-ins).
    const onTheRoad = status === "active" || status === "completed";
    const { start, end } = parseRange(body.startAt, body.endAt, { pastGraceMs: onTheRoad ? 90 * DAY : DAY });
    if (status === "active" && start.getTime() > Date.now() + 60 * 60 * 1000) {
      throw new ApiError("A hire that's on the road has already started — set the pick-up to now or earlier, or save it as confirmed.", 422, "validation");
    }
    const vehicleId = toInt(body.vehicleId, 0);
    const withDriver = Boolean(body.withDriver);
    const created = await withTransaction(async (tx) => {
      const vehicle = await lockAvailableVehicle(tx, orgId, vehicleId, start, end);
      const customerId = await resolveCustomerId(tx, orgId, body.customerId);
      let contact = {
        customerName: optionalString(body.customerName, 160),
        customerPhone: optionalString(body.customerPhone, 40),
        customerEmail: optionalString(body.customerEmail, 200),
      };
      if (customerId) {
        const [c] = await tx.select().from(customers).where(eq(customers.id, customerId)).limit(1);
        contact = {
          customerName: c?.name ?? contact.customerName,
          customerPhone: contact.customerPhone ?? c?.phone ?? null,
          customerEmail: contact.customerEmail ?? c?.email ?? null,
        };
      }
      const quote = quoteBooking(vehicle, start, end, withDriver, parseMoney(body.discount));
      const booking = await insertReturning(
        bookings,
        {
          organizationId: orgId,
          reference: reference("BK"),
          vehicleId: vehicle.id,
          customerId,
          customerName: requireString(contact.customerName, "Customer name", 160),
          customerPhone: contact.customerPhone,
          customerEmail: contact.customerEmail,
          startAt: start,
          endAt: end,
          pickupLocation: optionalString(body.pickupLocation, 200),
          dropoffLocation: optionalString(body.dropoffLocation, 200),
          withDriver,
          driverName: optionalString(body.driverName, 120),
          status,
          ...quote,
          // The status follows the money: unpaid, part-paid or paid (a refund is set separately).
          paidCents: paidNow(body, quote.totalCents),
          paymentStatus: body.paymentStatus === "refunded" ? "refunded" : paymentState(paidNow(body, quote.totalCents), quote.totalCents),
          channel: "pos",
          notes: optionalString(body.notes, 1000),
          createdBy: session.user.id,
        },
        tx,
      );
      // Money taken at the counter goes into the payment history too.
      if (booking.paidCents > 0) {
        await tx.insert(orderPayments).values({ organizationId: orgId, sourceType: "booking", sourceId: booking.id, amountCents: booking.paidCents, method: "cash", note: "Received when booking", recordedBy: session.user.id });
      }
      return booking;
    });
    await logActivity(
      orgId,
      session.user.id,
      session.user.name,
      "created",
      "booking",
      `Booked ${created.reference} for ${created.customerName} · ${formatMoney(created.totalCents, session.org.currency)}`,
    );
    return NextResponse.json({ booking: created }, { status: 201 });
  } catch (error) {
    return jsonError(error);
  }
}
