import { randomBytes } from "node:crypto";
import { ASSIGNABLE_ROLES, PRODUCTS, roleFitsProducts, roleLabel } from "@/lib/access";
import { NextResponse } from "next/server";
import { and, count, eq } from "drizzle-orm";
import { db } from "@/db";
import { memberships, sales, users } from "@/db/schema";
import { insertReturning, withTransaction } from "@/db/crud";
import {
  ApiError,
  assertModule,
  assertWithinLimit,
  auth,
  jsonError,
  logActivity,
  normaliseEmail,
  optionalString,
  readJson,
  requireManager,
  toInt,
  type OrgScope,
} from "@/lib/api-helpers";
import { hashPassword } from "@/lib/auth";
import { sendTeamInvite } from "@/lib/notifications";
import { createToken } from "@/lib/verification";

export const dynamic = "force-dynamic";

type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

/** Owners (and the platform owner) manage admins; admins can only manage staff. */
function assertCanAssign(scope: OrgScope, role: string) {
  if (role === "admin" && !scope.isOrgOwner && !scope.isPlatformOwner) {
    throw new ApiError("Only the organisation owner can manage admins.", 403, "forbidden");
  }
}

/** A dispatcher at a company with no fleet (and so on) would have nothing to do. */
function assertRoleFits(products: readonly string[], role: string) {
  if (!roleFitsProducts(role, products)) {
    const using = products.map((p) => PRODUCTS[p as keyof typeof PRODUCTS]?.name ?? p).join(", ");
    throw new ApiError(`${roleLabel(role)} doesn't fit this company — it uses ${using}. Add the product in Settings first.`, 422, "role_mismatch");
  }
}

async function loadMember(orgId: number, userId: number) {
  const [row] = await db
    .select({
      membershipId: memberships.id,
      role: memberships.role,
      userId: users.id,
      name: users.name,
      email: users.email,
      verified: users.emailVerifiedAt,
    })
    .from(memberships)
    .innerJoin(users, eq(users.id, memberships.userId))
    .where(and(eq(memberships.organizationId, orgId), eq(memberships.userId, userId)))
    .limit(1);
  return row ?? null;
}

/** Lists the members of the active organisation. */
export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireManager(session, { write: false });
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: memberships.role,
        jobTitle: users.jobTitle,
        isBlocked: users.isBlocked,
        emailVerifiedAt: users.emailVerifiedAt,
        joinedAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(memberships.organizationId, orgId));
    const salesBy = await db
      .select({ userId: sales.soldBy, value: count() })
      .from(sales)
      .where(eq(sales.organizationId, orgId))
      .groupBy(sales.soldBy);
    const salesMap = new Map(salesBy.map((r) => [r.userId, Number(r.value)]));
    return NextResponse.json({
      members: rows.map((row) => ({ ...row, pending: !row.emailVerifiedAt, salesCount: salesMap.get(row.id) ?? 0 })),
    });
  } catch (error) {
    return jsonError(error);
  }
}

/** Adds someone to the organisation. New emails get an invitation to set a password. */
export async function POST(request: Request) {
  try {
    const session = await auth();
    const scope = requireManager(session);
    assertModule(session, "teamManagement");
    const body = await readJson<{ email?: string; name?: string; role?: string }>(request);
    const email = normaliseEmail(body.email);
    const role: AssignableRole = (ASSIGNABLE_ROLES as readonly string[]).includes(String(body.role))
      ? (String(body.role) as AssignableRole)
      : "staff";
    assertCanAssign(scope, role);
    assertRoleFits(session.org.products, role);
    const providedName = optionalString(body.name, 160);

    const result = await withTransaction(async (tx) => {
      await assertWithinLimit(session, "users", tx);
      const [existing] = await tx.select().from(users).where(eq(users.email, email)).limit(1);
      if (existing) {
        const [already] = await tx
          .select({ id: memberships.id })
          .from(memberships)
          .where(and(eq(memberships.organizationId, scope.orgId), eq(memberships.userId, existing.id)))
          .limit(1);
        if (already) throw new ApiError(`${email} is already in this organisation.`, 409, "conflict");
        await tx.insert(memberships).values({ organizationId: scope.orgId, userId: existing.id, role });
        return { user: existing, isNew: false };
      }
      const created = await insertReturning(
        users,
        {
          name: providedName ?? email.split("@")[0],
          email,
          // Unusable random password until the invite link is used.
          passwordHash: hashPassword(randomBytes(32).toString("hex")),
          role: "user",
          accent: "indigo",
        },
        tx,
      );
      await tx.insert(memberships).values({ organizationId: scope.orgId, userId: created.id, role });
      return { user: created, isNew: true };
    });

    const token = result.isNew || !result.user.emailVerifiedAt ? await createToken(result.user.id, "invite") : null;
    const mail = await sendTeamInvite({
      to: result.user.email,
      name: result.user.name,
      inviterName: session.user.name,
      organizationName: session.org.name,
      organizationId: scope.orgId,
      role,
      token,
    });

    await logActivity(scope.orgId, session.user.id, session.user.name, "invited", "team", `Added ${email} as ${role}`);
    return NextResponse.json(
      {
        member: {
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
          role,
          jobTitle: result.user.jobTitle,
          isBlocked: result.user.isBlocked,
          emailVerifiedAt: result.user.emailVerifiedAt,
          joinedAt: new Date(),
          pending: !result.user.emailVerifiedAt,
          salesCount: 0,
        },
        mailStatus: mail.status,
      },
      { status: 201 },
    );
  } catch (error) {
    return jsonError(error);
  }
}

/** Changes a member's role, or re-sends a pending invitation. Body: { userId, role } | { userId, action: "resend" } */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    const scope = requireManager(session);
    const body = await readJson<{ userId?: number | string; role?: string; action?: string }>(request);
    const userId = toInt(body.userId, 0);
    const member = userId > 0 ? await loadMember(scope.orgId, userId) : null;
    if (!member) throw new ApiError("Member not found.", 404, "not_found");

    if (body.action === "resend") {
      if (member.verified) throw new ApiError(`${member.email} has already joined.`, 409, "conflict");
      assertCanAssign(scope, member.role);
      const token = await createToken(member.userId, "invite");
      const mail = await sendTeamInvite({
        to: member.email,
        name: member.name,
        inviterName: session.user.name,
        organizationName: session.org.name,
        organizationId: scope.orgId,
        role: member.role,
        token,
      });
      return NextResponse.json({ ok: true, mailStatus: mail.status });
    }

    if (member.userId === session.user.id) throw new ApiError("You can't change your own role.", 400, "validation");
    if (member.role === "owner") throw new ApiError("The organisation owner's role can't be changed.", 400, "validation");
    const role = String(body.role);
    if (!(ASSIGNABLE_ROLES as readonly string[]).includes(role)) {
      throw new ApiError("Choose admin or staff.", 422, "validation");
    }
    assertCanAssign(scope, member.role);
    assertCanAssign(scope, role);
    assertRoleFits(session.org.products, role);

    await db.update(memberships).set({ role }).where(eq(memberships.id, member.membershipId));
    await logActivity(scope.orgId, session.user.id, session.user.name, "updated", "team", `Changed ${member.email} to ${role}`);
    return NextResponse.json({ ok: true, role });
  } catch (error) {
    return jsonError(error);
  }
}

/** Removes a member from the organisation (their account stays). ?userId= */
export async function DELETE(request: Request) {
  try {
    const session = await auth();
    const scope = requireManager(session);
    const userId = toInt(new URL(request.url).searchParams.get("userId"), 0);
    const member = userId > 0 ? await loadMember(scope.orgId, userId) : null;
    if (!member) throw new ApiError("Member not found.", 404, "not_found");
    if (member.role === "owner") throw new ApiError("The organisation owner can't be removed.", 400, "validation");
    if (member.userId === session.user.id) throw new ApiError("You can't remove yourself.", 400, "validation");
    assertCanAssign(scope, member.role);

    await db.delete(memberships).where(eq(memberships.id, member.membershipId));
    await logActivity(scope.orgId, session.user.id, session.user.name, "removed", "team", `Removed ${member.email}`);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
