import { NextResponse } from "next/server";
import { and, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import { bookings, customers } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import { auth, jsonError, logActivity, optionalString, parseMoney, readJson, reference, requireOrg, requirePermission, requireString, toInt } from "@/lib/api-helpers";
import { resolveCustomerId } from "@/lib/documents";
import { lockAvailableVehicle, parseRange, pickBookingStatus, pickPaymentStatus, quoteBooking } from "@/lib/fleet";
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

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "bookings.write");
    const body = await readJson<BookingBody>(request);
    const { start, end } = parseRange(body.startAt, body.endAt);
    const vehicleId = toInt(body.vehicleId, 0);
    const withDriver = Boolean(body.withDriver);
    const status = pickBookingStatus(body.status, "confirmed");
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
      return insertReturning(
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
          paymentStatus: pickPaymentStatus(body.paymentStatus),
          ...quote,
          paidCents: Math.min(parseMoney(body.paid), quote.totalCents + quote.depositCents),
          channel: "pos",
          notes: optionalString(body.notes, 1000),
          createdBy: session.user.id,
        },
        tx,
      );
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
