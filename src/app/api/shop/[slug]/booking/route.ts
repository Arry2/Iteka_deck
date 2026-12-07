import { notifyStaff } from "@/lib/notify";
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
import { lockAvailableVehicle, onlinePriced, parseRange, quoteBooking } from "@/lib/fleet";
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
    await rateLimit(`shop:booking:${clientIp(request)}`, 6, 60 * 60_000);
    await rateLimit(`shop:booking:org:${shop.org.id}`, 200, 60 * 60_000);

    const body = await readJson<Record<string, unknown>>(request);
    if (body.website) throw new ApiError("Request could not be sent.", 422, "validation");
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
      const locked = await lockAvailableVehicle(tx, orgId, boundedInt(body.vehicleId), start, end);
      if (!locked.shopPublished) throw new ApiError("That vehicle isn't offered online.", 404, "not_found");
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
      });
      await notifyStaff(orgId, "bookings", {
        kind: "booking_request",
        title: `New hire request ${booking.created.reference}`,
        body: `${name} · ${booking.vehicle.name} · ${booking.created.days} day${booking.created.days === 1 ? "" : "s"} · ${totalLabel}`,
        link: "/dashboard/bookings",
      });
    });
    return NextResponse.json(
      { reference: booking.created.reference, totalCents: booking.created.totalCents, days: booking.created.days },
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error);
  }
}
