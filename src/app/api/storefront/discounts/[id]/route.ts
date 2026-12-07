import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { discountCodes } from "@/db/schema";
import { deleteReturning, updateReturning } from "@/db/crud";
import { ApiError, auth, jsonError, parseId, readJson, requirePermission } from "@/lib/api-helpers";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** PATCH { active } — switch a code on/off. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "shop.manage");
    const body = await readJson<{ active?: boolean }>(request);
    const updated = await updateReturning(discountCodes, parseId((await params).id, "code id"), { active: Boolean(body.active) }, { where: eq(discountCodes.organizationId, orgId) });
    if (!updated) throw new ApiError("Code not found.", 404, "not_found");
    return NextResponse.json({ code: updated });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "shop.manage");
    const deleted = await deleteReturning(discountCodes, parseId((await params).id, "code id"), { where: eq(discountCodes.organizationId, orgId) });
    if (!deleted) throw new ApiError("Code not found.", 404, "not_found");
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
