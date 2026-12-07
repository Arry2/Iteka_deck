import { NextResponse } from "next/server";
import { deleteMediaFor } from "@/lib/media";
import { and, count, eq } from "drizzle-orm";
import { db } from "@/db";
import { bookings, vehicles } from "@/db/schema";
import { deleteReturning, updateReturning } from "@/db/crud";
import { ApiError, auth, isUniqueViolation, jsonError, logActivity, parseId, readJson, requirePermission } from "@/lib/api-helpers";
import { parseVehicleInput, type VehicleBody } from "@/lib/fleet";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "fleet.write");
    const id = parseId((await params).id, "vehicle id");
    const input = parseVehicleInput(await readJson<VehicleBody>(request));
    try {
      const updated = await updateReturning(vehicles, id, input, { where: eq(vehicles.organizationId, orgId) });
      if (!updated) throw new ApiError("Vehicle not found.", 404, "not_found");
      await logActivity(orgId, session.user.id, session.user.name, "updated", "vehicle", `Updated ${updated.name}`);
      return NextResponse.json({ vehicle: updated });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ApiError(`A vehicle with plate ${input.plate} already exists.`, 409, "conflict");
      throw error;
    }
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "fleet.write");
    const id = parseId((await params).id, "vehicle id");
    // Booking history is part of the books — retire instead of deleting.
    const [used] = await db
      .select({ value: count() })
      .from(bookings)
      .where(and(eq(bookings.organizationId, orgId), eq(bookings.vehicleId, id)));
    if (Number(used?.value ?? 0) > 0) {
      throw new ApiError("This vehicle has bookings. Set its status to Retired instead of deleting it.", 409, "in_use");
    }
    const deleted = await deleteReturning(vehicles, id, { where: eq(vehicles.organizationId, orgId) });
    if (!deleted) throw new ApiError("Vehicle not found.", 404, "not_found");
    await deleteMediaFor(orgId, "vehicle", id);
    await logActivity(orgId, session.user.id, session.user.name, "deleted", "vehicle", `Deleted ${deleted.name}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
