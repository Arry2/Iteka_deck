import { NextResponse } from "next/server";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { vehicles } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { ApiError, assertWithinLimit, auth, isUniqueViolation, jsonError, logActivity, readJson, requireOrg, requirePermission } from "@/lib/api-helpers";
import { parseVehicleInput, type VehicleBody } from "@/lib/fleet";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const rows = await db.select().from(vehicles).where(eq(vehicles.organizationId, orgId)).orderBy(asc(vehicles.name));
    return NextResponse.json({ vehicles: rows });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "fleet.write");
    const input = parseVehicleInput(await readJson<VehicleBody>(request));
    await assertWithinLimit(session, "vehicles");
    try {
      const created = await insertReturning(vehicles, { organizationId: orgId, ...input });
      await logActivity(orgId, session.user.id, session.user.name, "created", "vehicle", `Added ${created.name} (${created.plate})`);
      return NextResponse.json({ vehicle: created }, { status: 201 });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ApiError(`A vehicle with plate ${input.plate} already exists.`, 409, "conflict");
      throw error;
    }
  } catch (error) {
    return jsonError(error);
  }
}
