import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { discountCodes } from "@/db/schema";
import { insertReturning } from "@/db/crud";
import { ApiError, auth, boundedInt, isUniqueViolation, jsonError, logActivity, parseMoney, readJson, requireOrg, requirePermission } from "@/lib/api-helpers";
import { normaliseCode } from "@/lib/pricing";
import { endOfDateInput } from "@/lib/format";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const rows = await db.select().from(discountCodes).where(eq(discountCodes.organizationId, orgId)).orderBy(desc(discountCodes.createdAt));
    return NextResponse.json({ codes: rows });
  } catch (error) {
    return jsonError(error);
  }
}

function parseCodeInput(body: Record<string, unknown>) {
  const code = normaliseCode(body.code);
  if (code.length < 3) throw new ApiError("Codes need at least 3 letters or numbers.", 422, "validation");
  const kind = body.kind === "fixed" ? "fixed" : "percent";
  const value = kind === "percent" ? boundedInt(body.value, { min: 0, max: 90 }) : parseMoney(body.value);
  if (value <= 0) throw new ApiError(kind === "percent" ? "Enter a percentage between 1 and 90." : "Enter an amount off.", 422, "validation");
  // A plain date means the code works until the end of that day, company time.
  const endsAt = body.endsAt ? endOfDateInput(String(body.endsAt)) : null;
  if (endsAt && Number.isNaN(endsAt.getTime())) throw new ApiError("Invalid end date.", 422, "validation");
  if (endsAt && endsAt.getTime() <= Date.now()) throw new ApiError("The end date has already passed.", 422, "validation");
  if (endsAt && endsAt.getTime() > Date.now() + 3 * 366 * 86400000) throw new ApiError("Choose an end date within 3 years.", 422, "validation");
  return {
    code,
    kind,
    value,
    appliesTo: body.appliesTo === "shop" || body.appliesTo === "hire" ? body.appliesTo : "all",
    minOrderCents: parseMoney(body.minOrder),
    maxUses: body.maxUses ? boundedInt(body.maxUses, { min: 1, max: 1_000_000 }) : null,
    endsAt,
    active: body.active === undefined ? true : Boolean(body.active),
  };
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requirePermission(session, "shop.manage");
    const input = parseCodeInput(await readJson<Record<string, unknown>>(request));
    try {
      const created = await insertReturning(discountCodes, { organizationId: orgId, ...input });
      await logActivity(orgId, session.user.id, session.user.name, "created", "discount", `Created code ${created.code}`);
      return NextResponse.json({ code: created }, { status: 201 });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ApiError(`The code ${input.code} already exists.`, 409, "conflict");
      throw error;
    }
  } catch (error) {
    return jsonError(error);
  }
}
