import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, organizations } from "@/db/schema";
import { ApiError, auth, jsonError, readJson, toInt } from "@/lib/api-helpers";
import { ORG_COOKIE } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Switches the caller's active organisation. Body: { organizationId } */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const body = await readJson<{ organizationId?: number | string }>(request);
    const organizationId = toInt(body.organizationId, 0);
    if (organizationId <= 0) throw new ApiError("Choose an organisation.", 422, "validation");

    const [membership] = await db
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(eq(memberships.userId, session.user.id), eq(memberships.organizationId, organizationId)),
      )
      .limit(1);
    if (!membership) throw new ApiError("You are not a member of that organisation.", 403, "forbidden");

    const jar = await cookies();
    jar.set(ORG_COOKIE, String(organizationId), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 30,
    });

    const [org] = await db
      .select({ name: organizations.name, slug: organizations.slug })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);

    return NextResponse.json({ ok: true, organizationId, name: org?.name ?? "" });
  } catch (error) {
    return jsonError(error);
  }
}

/** Lists the caller's organisations. */
export async function GET() {
  try {
    const session = await auth();
    return NextResponse.json({
      orgs: session.orgs.map((o) => ({ id: o.id, name: o.name, role: o.role, plan: o.plan })),
      activeId: session.org.id,
    });
  } catch (error) {
    return jsonError(error);
  }
}
