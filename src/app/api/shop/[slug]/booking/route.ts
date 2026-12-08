import { notifyStaff } from "@/lib/notify";
import { proofToken, trackUrl } from "@/lib/balances";
import { after, NextResponse } from "next/server";
import { bookings } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import {
  ApiError,
  boundedInt,
  clientIp,
  EMAIL_RE,
  jsonError,
  optionalString,
  rateLimit,
  readJson,
  reference,
  requireString,
} from "@/lib/api-helpers";
import { candidateIds, lockAvailableVehicle, onlinePriced, parseRange, quoteBooking } from "@/lib/fleet";
import { applyDiscountCode } from "@/lib/pricing";
import { getShopper } from "@/lib/shop-auth";
import { formatMoney } from "@/lib/format";
import { sendShopNotification } from "@/lib/notifications";
import { loadStorefront, orgManagers } from "@/lib/shop";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/** POST — a visitor requests a vehicle. Held as a "request" until staff confirm it. */
export async function POST(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop || !shop.rentalsEnabled) throw new ApiError("Vehicle hire isn't available here.", 404, "not_found");
    await rateLimit(`shop:booking:${clientIp(request)}`, 10, 60 * 60_000);
    await rateLimit(`shop:booking:org:${shop.org.id}`, 200, 60 * 60_000);

    const body = await readJson<Record<string, unknown>>(request);
    // Spam trap (an invisible field only robots fill). Its old name, "website", was autofilled by phones.
    if (body.hpx) throw new ApiError("Request could not be sent.", 422, "validation");
    const name = requireString(body.name, "Your name", 160);
    const phone = requireString(body.phone, "Phone number", 40);
    if (!/^[+0-9 ()-]{7,20}$/.test(phone)) throw new ApiError("Enter a valid phone number.", 422, "validation");
    const email = optionalString(body.email, 200)?.toLowerCase() ?? null;
    if (email && !EMAIL_RE.test(email)) throw new ApiError("Enter a valid email address.", 422, "validation");
    const { start, end } = parseRange(body.startAt, body.endAt, { allowPast: false });
    const withDriver = Boolean(body.withDriver);
    const orgId = shop.org.id;
    const shopper = await getShopper(orgId);

    const booking = await withTransaction(async (tx) => {
      // Identical cars are offered as one listing: take the first unit that's free on these dates.
      const ids = candidateIds(Array.isArray(body.vehicleIds) ? body.vehicleIds.join(",") : body.vehicleIds, body.vehicleId);
      if (!ids.length) boundedInt(body.vehicleId);
      let locked: Awaited<ReturnType<typeof lockAvailableVehicle>> | null = null;
      let lastError: unknown = null;
      for (const id of ids) {
        try {
          const unit = await lockAvailableVehicle(tx, orgId, id, start, end);
          if (!unit.shopPublished) throw new ApiError("That vehicle isn't offered online.", 404, "not_found");
          locked = unit;
          break;
        } catch (error) {
          if (!(error instanceof ApiError)) throw error;
          lastError = error;
        }
      }
      if (!locked) {
        // Visitors never see other customers' booking references.
        if (ids.length > 1 || (lastError instanceof ApiError && lastError.code === "double_booking")) {
          throw new ApiError(ids.length > 1 ? "All of these are booked on those dates. Choose other dates." : "Already booked on those dates. Choose other dates.", 409, "double_booking");
        }
        throw lastError ?? new ApiError("Vehicle not found.", 404, "not_found");
      }
      const vehicle = onlinePriced(locked);
      const before = quoteBooking(vehicle, start, end, withDriver);
      const discount = await applyDiscountCode(tx, orgId, body.code, "hire", before.totalCents, { consume: true });
      const quote = quoteBooking(vehicle, start, end, withDriver, discount?.discountCents ?? 0);
      const created = await insertReturning(
        bookings,
        {
          organizationId: orgId,
          reference: reference("BK"),
          vehicleId: vehicle.id,
          customerName: name,
          customerPhone: phone,
          customerEmail: email,
          startAt: start,
          endAt: end,
          pickupLocation: optionalString(body.pickupLocation, 200),
          dropoffLocation: optionalString(body.dropoffLocation, 200),
          withDriver,
          status: "request",
          paymentStatus: "unpaid",
          ...quote,
          channel: "online",
          shopCustomerId: shopper?.id ?? null,
          customerId: shopper?.customerId ?? null,
          discountCode: discount?.code ?? null,
          notes: optionalString(body.note, 500),
        },
        tx,
      );
      return { created, vehicle };
    });

    const totalLabel = formatMoney(booking.created.totalCents, shop.org.currency);
    after(async () => {
      await sendShopNotification({
        organizationId: orgId,
        shopName: shop.org.name,
        kind: "booking",
        reference: booking.created.reference,
        customerName: name,
        customerPhone: phone,
        customerEmail: email,
        totalLabel,
        lines: [
          `${booking.vehicle.name} (${booking.created.days} day${booking.created.days === 1 ? "" : "s"}${withDriver ? ", with driver" : ""})`,
          `${start.toISOString().slice(0, 16).replace("T", " ")} → ${end.toISOString().slice(0, 16).replace("T", " ")} UTC`,
        ],
        staff: await orgManagers(orgId),
        trackUrl: trackUrl(shop.org.slug, orgId, "booking", booking.created.id, booking.created.reference),
      });
      await notifyStaff(orgId, "bookings", {
        kind: "booking_request",
        title: `New hire request ${booking.created.reference}`,
        body: `${name} · ${booking.vehicle.name} · ${booking.created.days} day${booking.created.days === 1 ? "" : "s"} · ${totalLabel}`,
        link: "/dashboard/bookings",
      });
    });
    return NextResponse.json(
      {
        reference: booking.created.reference,
        totalCents: booking.created.totalCents,
        days: booking.created.days,
        // Lets this visitor send a proof of payment later, even as a guest.
        proofToken: proofToken(orgId, "booking", booking.created.id),
      },
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error);
  }
}
