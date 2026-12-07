import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { vehicles } from "@/db/schema";
import { ApiError, auth, jsonError, parseMoney, requireOrg, toInt } from "@/lib/api-helpers";
import { findConflicts, parseRange, quoteBooking } from "@/lib/fleet";

export const dynamic = "force-dynamic";

/** GET ?vehicleId&start&end&withDriver&discount&exclude — live quote + clash check for the booking form. */
export async function GET(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const q = new URL(request.url).searchParams;
    const { start, end } = parseRange(q.get("start"), q.get("end"));
    const [vehicle] = await db
      .select()
      .from(vehicles)
      .where(and(eq(vehicles.id, toInt(q.get("vehicleId"), 0)), eq(vehicles.organizationId, orgId)))
      .limit(1);
    if (!vehicle) throw new ApiError("Vehicle not found.", 404, "not_found");
    const conflicts = await findConflicts(db, orgId, vehicle.id, start, end, toInt(q.get("exclude"), 0) || undefined);
    return NextResponse.json({
      available: vehicle.status === "available" && conflicts.length === 0,
      vehicleStatus: vehicle.status,
      conflicts,
      quote: quoteBooking(vehicle, start, end, q.get("withDriver") === "true", parseMoney(q.get("discount"))),
    });
  } catch (error) {
    return jsonError(error);
  }
}
