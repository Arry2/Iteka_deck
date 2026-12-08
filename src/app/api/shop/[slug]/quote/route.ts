import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { vehicles } from "@/db/schema";
import { ApiError, clientIp, jsonError, rateLimit } from "@/lib/api-helpers";
import { candidateIds, findConflicts, onlinePriced, parseRange, quoteBooking } from "@/lib/fleet";
import { applyDiscountCode } from "@/lib/pricing";
import { loadStorefront } from "@/lib/shop";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ slug: string }> };

/** GET ?vehicleIds|vehicleId&start&end&withDriver — public price + availability (no booking details exposed). */
export async function GET(request: Request, { params }: Params) {
  try {
    const shop = await loadStorefront((await params).slug);
    if (!shop || !shop.rentalsEnabled) throw new ApiError("Vehicle hire isn't available here.", 404, "not_found");
    await rateLimit(`shop:quote:${clientIp(request)}`, 120, 10 * 60_000);
    const q = new URL(request.url).searchParams;
    const { start, end } = parseRange(q.get("start"), q.get("end"), { allowPast: false });
    const ids = candidateIds(q.get("vehicleIds"), q.get("vehicleId"));
    const rows = ids.length
      ? await db
          .select()
          .from(vehicles)
          .where(and(inArray(vehicles.id, ids), eq(vehicles.organizationId, shop.org.id), eq(vehicles.shopPublished, true), eq(vehicles.status, "available")))
      : [];
    if (!rows.length) throw new ApiError("Vehicle not found.", 404, "not_found");
    const ordered = ids.map((id) => rows.find((r) => r.id === id)).filter((r): r is (typeof rows)[number] => Boolean(r));
    // The first unit that's free on these dates; how many of them are.
    let vehicle = ordered[0];
    let freeUnits = 0;
    for (const unit of ordered) {
      if ((await findConflicts(db, shop.org.id, unit.id, start, end)).length === 0) {
        if (freeUnits === 0) vehicle = unit;
        freeUnits += 1;
      }
    }
    const priced = onlinePriced(vehicle);
    const withDriver = q.get("withDriver") === "true";
    const before = quoteBooking(priced, start, end, withDriver);
    // A code is only previewed here — it's used up when the request is sent.
    let discount: Awaited<ReturnType<typeof applyDiscountCode>> = null;
    let codeError: string | null = null;
    try {
      discount = await applyDiscountCode(db, shop.org.id, q.get("code"), "hire", before.totalCents);
    } catch (error) {
      codeError = error instanceof Error ? error.message : "Invalid code.";
    }
    return NextResponse.json({
      available: freeUnits > 0,
      freeUnits,
      units: ordered.length,
      quote: quoteBooking(priced, start, end, withDriver, discount?.discountCents ?? 0),
      regularDailyRateCents: vehicle.dailyRateCents,
      code: discount?.code ?? null,
      codeError,
    });
  } catch (error) {
    return jsonError(error);
  }
}
