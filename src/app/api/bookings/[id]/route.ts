import { NextResponse } from "next/server";
import { paymentState } from "@/lib/balances";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, invoices } from "@/db/schema";
import { deleteReturning, updateReturning, withTransaction } from "@/db/crud";
import { ApiError, auth, jsonError, logActivity, optionalString, parseId, parseMoney, readJson, requireManager, requirePermission } from "@/lib/api-helpers";
import {
  DAY,
  assertTransition,
  HOLDING_STATUSES,
  lockAvailableVehicle,
  parseRange,
  pickBookingStatus,
  pickPaymentStatus,
  quoteBooking,
} from "@/lib/fleet";
import { companyBrand, notifyCustomer } from "@/lib/notify";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * PATCH — status moves (confirm, start hire, complete, cancel), payments, or
 * new dates/vehicle (re-checked for clashes and re-priced).
 */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId, canManage } = requirePermission(session, "bookings.write");
    const id = parseId((await params).id, "booking id");
    const body = await readJson<Record<string, unknown>>(request);

    let previousStatus = "";
    const updated = await withTransaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(bookings)
        .where(and(eq(bookings.id, id), eq(bookings.organizationId, orgId)))
        .limit(1)
        .for("update");
      if (!current) throw new ApiError("Booking not found.", 404, "not_found");
      previousStatus = current.status;

      const status = body.status === undefined ? current.status : pickBookingStatus(body.status, current.status as never);
      assertTransition(current.status, status);

      const changes: Partial<typeof bookings.$inferInsert> = { status };
      const datesChanged = body.startAt !== undefined || body.endAt !== undefined || body.vehicleId !== undefined || body.withDriver !== undefined || body.discount !== undefined;
      const reopening = !HOLDING_STATUSES.includes(current.status as never) && HOLDING_STATUSES.includes(status as never);

      if (current.status === "completed" && (status !== current.status || datesChanged)) {
        // Only one way out of "completed": a manager re-opening a return recorded by
        // mistake, keeping the same dates and price, before any invoice exists.
        if (status !== "active" || datesChanged) throw new ApiError("Completed bookings can't be changed.", 409, "locked");
        if (!canManage) throw new ApiError("Only an owner or admin can re-open a finished hire.", 403, "forbidden");
        const [invoice] = await tx
          .select({ number: invoices.number })
          .from(invoices)
          .where(and(eq(invoices.organizationId, orgId), eq(invoices.sourceType, "booking"), eq(invoices.sourceId, current.id)))
          .limit(1);
        if (invoice) throw new ApiError(`Invoice ${invoice.number} was already issued for this hire, so it can't be re-opened. Refund the invoice instead.`, 409, "invoiced");
        // Someone may have booked the vehicle for the remaining days since it came back.
        await lockAvailableVehicle(tx, orgId, current.vehicleId, current.startAt, current.endAt, current.id);
      } else if (datesChanged || reopening) {
        // Moving the pick-up back into the past isn't allowed (24 h grace); keeping an old one is fine.
        const startMoved = body.startAt !== undefined && new Date(String(body.startAt)).getTime() !== current.startAt.getTime();
        const { start, end } = parseRange(body.startAt ?? current.startAt.toISOString(), body.endAt ?? current.endAt.toISOString(), { pastGraceMs: startMoved ? DAY : Infinity });
        const vehicleId = body.vehicleId === undefined ? current.vehicleId : Number(body.vehicleId);
        const vehicle = await lockAvailableVehicle(tx, orgId, vehicleId, start, end, current.id);
        const withDriver = body.withDriver === undefined ? current.withDriver : Boolean(body.withDriver);
        const discount = body.discount === undefined ? current.discountCents : parseMoney(body.discount);
        Object.assign(changes, { vehicleId, startAt: start, endAt: end, withDriver }, quoteBooking(vehicle, start, end, withDriver, discount));
      }
      // Paid amount and payment status stay consistent: the status follows the money.
      const total = (changes.totalCents as number | undefined) ?? current.totalCents;
      const paid = Math.min(body.paid !== undefined ? parseMoney(body.paid) : current.paidCents, total);
      if (body.paid !== undefined || changes.totalCents !== undefined || body.paymentStatus !== undefined) {
        changes.paidCents = paid;
        const asked = body.paymentStatus === undefined ? current.paymentStatus : pickPaymentStatus(body.paymentStatus, current.paymentStatus as never);
        changes.paymentStatus = asked === "refunded" ? "refunded" : paymentState(paid, total);
      }
      if (body.driverName !== undefined) changes.driverName = optionalString(body.driverName, 120);
      if (body.pickupLocation !== undefined) changes.pickupLocation = optionalString(body.pickupLocation, 200);
      if (body.dropoffLocation !== undefined) changes.dropoffLocation = optionalString(body.dropoffLocation, 200);
      if (body.notes !== undefined) changes.notes = optionalString(body.notes, 1000);
      if (body.customerPhone !== undefined) changes.customerPhone = optionalString(body.customerPhone, 40);

      return updateReturning(bookings, id, changes, { where: eq(bookings.organizationId, orgId), exec: tx });
    });
    if (!updated) throw new ApiError("Booking not found.", 404, "not_found");
    const undo = previousStatus === "completed" && updated.status === "active" ? " (re-opened: return recorded by mistake)" : previousStatus === "active" && updated.status === "confirmed" ? " (start undone)" : "";
    await logActivity(orgId, session.user.id, session.user.name, "updated", "booking", `${updated.reference} → ${updated.status}${undo}`);
    if (updated.shopCustomerId && updated.status !== previousStatus) {
      // Status updates reach the customer inside their account (no email).
      const brand = await companyBrand(orgId);
      const when = `${formatDate(updated.startAt)} → ${formatDate(updated.endAt)}`;
      const messages: Record<string, [string, string]> = {
        confirmed: [`Booking ${updated.reference} confirmed`, `Your booking for ${when} is confirmed. We'll be ready at pick-up.`],
        active: [`You're on the road — ${updated.reference}`, `Your hire has started. Return by ${formatDate(updated.endAt)}.`],
        completed: [`Thanks for returning — ${updated.reference}`, "The vehicle is back. Confirm the hire in your account to get your invoice."],
        cancelled: [`Booking ${updated.reference} cancelled`, `${brand?.name ?? "The company"} cancelled this booking. Contact them if this is unexpected.`],
      };
      if (previousStatus === "completed") messages.active = [`Hire re-opened — ${updated.reference}`, `The return was recorded by mistake, so your hire is open again. Please return by ${formatDate(updated.endAt)}.`];
      if (previousStatus === "active") messages.confirmed = [`Hire not started yet — ${updated.reference}`, "The start of your hire was recorded by mistake. Your booking is still confirmed."];
      const message = messages[updated.status];
      if (message) {
        await notifyCustomer(orgId, updated.shopCustomerId, {
          kind: `booking_${updated.status}`,
          title: message[0],
          body: message[1],
          link: brand ? `/shop/${brand.slug}/account?tab=bookings` : null,
        });
      }
    }
    return NextResponse.json({ booking: updated });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const id = parseId((await params).id, "booking id");
    const [row] = await db.select().from(bookings).where(and(eq(bookings.id, id), eq(bookings.organizationId, orgId))).limit(1);
    if (!row) throw new ApiError("Booking not found.", 404, "not_found");
    if (row.status === "active" || row.status === "completed") {
      throw new ApiError("Vehicles on hire and finished bookings stay on record. Cancel instead.", 409, "locked");
    }
    await deleteReturning(bookings, id, { where: eq(bookings.organizationId, orgId) });
    await logActivity(orgId, session.user.id, session.user.name, "deleted", "booking", `Deleted ${row.reference}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
