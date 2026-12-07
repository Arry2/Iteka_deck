import "server-only";

/**
 * What only the platform owner can do: gift a plan, give a discount, end a
 * gift, delete a company, delete an account. Callers must check assertOwner().
 */
import { and, asc, desc, eq, inArray, isNotNull, lte, ne } from "drizzle-orm";
import { db } from "@/db";
import { memberships, organizations, sessions, subscriptions, users } from "@/db/schema";
import { withTransaction } from "@/db/crud";
import { ApiError } from "@/lib/api-helpers";
import { formatDate } from "@/lib/format";
import { notifyStaff } from "@/lib/notify";
import { PLANS, type PlanId } from "@/lib/plans";

const MONTH = 30 * 86400000;

async function latestSubscription(orgId: number) {
  const [sub] = await db.select().from(subscriptions).where(eq(subscriptions.organizationId, orgId)).orderBy(desc(subscriptions.updatedAt)).limit(1);
  return sub ?? null;
}

async function setPlan(orgId: number, byUserId: number, values: { plan: PlanId; grantedByOwner: boolean; currentPeriodEnd: Date | null }) {
  await db.update(organizations).set({ plan: values.plan }).where(eq(organizations.id, orgId));
  const sub = await latestSubscription(orgId);
  const row = { ...values, status: "active", updatedAt: new Date() };
  if (sub) await db.update(subscriptions).set(row).where(eq(subscriptions.id, sub.id));
  else await db.insert(subscriptions).values({ organizationId: orgId, userId: byUserId, seats: 1, billingCycle: "monthly", ...row });
}

/** Free Pro (or Business) for a number of months, for a company on the Starter plan. */
export async function giftPlan(orgId: number, byUserId: number, plan: PlanId, months: number) {
  if (plan === "free") throw new ApiError("Choose Pro or Business to gift.", 422, "validation");
  if (!Number.isInteger(months) || months < 1 || months > 24) throw new ApiError("Gift between 1 and 24 months.", 422, "validation");
  const [org] = await db.select({ id: organizations.id, name: organizations.name, plan: organizations.plan }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
  if (!org) throw new ApiError("Company not found.", 404, "not_found");
  const sub = await latestSubscription(orgId);
  const current = (sub?.plan ?? org.plan) as PlanId;
  const isGift = Boolean(sub?.grantedByOwner && sub.currentPeriodEnd);
  if (current !== "free" && !isGift) {
    throw new ApiError(`${org.name} is already on ${PLANS[current]?.name ?? current}. Gifts are for companies on the Starter plan.`, 409, "not_starter");
  }
  // Gifting again while a gift runs extends it from its current end.
  const from = isGift && sub?.currentPeriodEnd && sub.currentPeriodEnd.getTime() > Date.now() ? sub.currentPeriodEnd.getTime() : Date.now();
  const endsAt = new Date(from + months * MONTH);
  await setPlan(orgId, byUserId, { plan, grantedByOwner: true, currentPeriodEnd: endsAt });
  await notifyStaff(
    orgId,
    "billing",
    {
      kind: "plan_gift",
      title: `🎁 A gift from Itekadeck: ${PLANS[plan].name} until ${formatDate(endsAt)}`,
      body: `Enjoy every ${PLANS[plan].name} feature free for ${months} month${months === 1 ? "" : "s"}. After ${formatDate(endsAt)} you go back to Starter unless you upgrade.`,
      link: "/dashboard/subscription",
    },
    { email: { subject: `A gift from Itekadeck: ${PLANS[plan].name} free for ${months} month${months === 1 ? "" : "s"}`, lines: [`Plan: ${PLANS[plan].name}`, `Free until: ${formatDate(endsAt)}`], template: "plan_gift" } },
  );
  return { plan, endsAt };
}

/** Ends a gift now: back to Starter. */
export async function endGift(orgId: number, byUserId: number) {
  const sub = await latestSubscription(orgId);
  if (!sub?.grantedByOwner) throw new ApiError("This company has no gifted plan.", 409, "no_gift");
  await setPlan(orgId, byUserId, { plan: "free", grantedByOwner: false, currentPeriodEnd: null });
}

/** Back to Starter for every gift whose time is up. Safe to call often. */
export async function expireGifts(now = new Date()) {
  const due = await db
    .select({ id: subscriptions.id, orgId: subscriptions.organizationId, plan: subscriptions.plan })
    .from(subscriptions)
    .where(and(eq(subscriptions.grantedByOwner, true), isNotNull(subscriptions.currentPeriodEnd), lte(subscriptions.currentPeriodEnd, now), ne(subscriptions.plan, "free")));
  for (const sub of due) {
    await db.update(subscriptions).set({ plan: "free", grantedByOwner: false, currentPeriodEnd: null, updatedAt: new Date() }).where(eq(subscriptions.id, sub.id));
    await db.update(organizations).set({ plan: "free" }).where(eq(organizations.id, sub.orgId));
    await notifyStaff(sub.orgId, "billing", {
      kind: "plan_gift_ended",
      title: `Your ${PLANS[sub.plan as PlanId]?.name ?? "gifted"} gift has ended`,
      body: "You're back on the Starter plan. Your data is safe — upgrade any time to get every feature back.",
      link: "/dashboard/subscription",
    });
  }
  return due.length;
}

/** Percentage off the company's plan (0 removes it). */
export async function setDiscount(orgId: number, percent: number, endsAt: Date | null, note: string | null) {
  if (!Number.isInteger(percent) || percent < 0 || percent > 90) throw new ApiError("Discount must be between 0 and 90 %.", 422, "validation");
  if (endsAt && endsAt.getTime() <= Date.now()) throw new ApiError("The end date must be in the future.", 422, "validation");
  await db
    .update(organizations)
    .set({ discountPercent: percent, discountEndsAt: percent ? endsAt : null, discountNote: percent ? note : null })
    .where(eq(organizations.id, orgId));
  if (percent) {
    await notifyStaff(orgId, "billing", {
      kind: "plan_discount",
      title: `${percent}% off your Itekadeck plan`,
      body: `Itekadeck gave you ${percent}% off every paid plan${endsAt ? ` until ${formatDate(endsAt)}` : ""}.${note ? ` ${note}` : ""}`,
      link: "/dashboard/subscription",
    });
  }
}

/** Deletes a company and everything in it. The name must be typed to confirm. */
export async function deleteOrganization(orgId: number, confirmName: string) {
  const [org] = await db.select({ id: organizations.id, name: organizations.name }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
  if (!org) throw new ApiError("Company not found.", 404, "not_found");
  if (confirmName.trim() !== org.name) throw new ApiError(`Type the company name exactly ("${org.name}") to delete it.`, 422, "confirm_name");
  await db.delete(organizations).where(eq(organizations.id, orgId));
  return org;
}

export type DeletePlan = {
  user: { id: number; name: string; email: string };
  /** Companies where this person is the only member: deleted with them. */
  companiesDeleted: string[];
  /** Companies they own that have other members: ownership passes on. */
  companiesHandedOver: Array<{ name: string; newOwner: string }>;
};

/** What deleting an account would do, without doing it. */
export async function planUserDeletion(userId: number, actingUserId: number): Promise<DeletePlan & { orgIdsToDelete: number[]; handovers: Array<{ orgId: number; userId: number }> }> {
  if (userId === actingUserId) throw new ApiError("You can't delete your own account.", 400, "validation");
  const [target] = await db.select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).where(eq(users.id, userId)).limit(1);
  if (!target) throw new ApiError("Account not found.", 404, "not_found");
  if (target.role === "owner") throw new ApiError("That's a platform owner. Remove their platform-owner role first.", 409, "platform_owner");

  const mine = await db.select({ orgId: memberships.organizationId, role: memberships.role }).from(memberships).where(eq(memberships.userId, userId));
  const orgIds = mine.map((m) => m.orgId);
  const everyone = orgIds.length
    ? await db
        .select({ orgId: memberships.organizationId, userId: memberships.userId, role: memberships.role, name: users.name, joined: memberships.createdAt })
        .from(memberships)
        .innerJoin(users, eq(users.id, memberships.userId))
        .where(inArray(memberships.organizationId, orgIds))
        .orderBy(asc(memberships.createdAt))
    : [];
  const orgs = orgIds.length ? await db.select({ id: organizations.id, name: organizations.name, ownerUserId: organizations.ownerUserId }).from(organizations).where(inArray(organizations.id, orgIds)) : [];

  const plan = { user: { id: target.id, name: target.name, email: target.email }, companiesDeleted: [] as string[], companiesHandedOver: [] as DeletePlan["companiesHandedOver"], orgIdsToDelete: [] as number[], handovers: [] as Array<{ orgId: number; userId: number }> };
  for (const org of orgs) {
    const others = everyone.filter((m) => m.orgId === org.id && m.userId !== userId);
    const myRole = mine.find((m) => m.orgId === org.id)?.role;
    if (!others.length) {
      plan.companiesDeleted.push(org.name);
      plan.orgIdsToDelete.push(org.id);
    } else if (myRole === "owner" || org.ownerUserId === userId) {
      // Hand the company to someone who already runs it: an owner, then an admin, then the longest-serving member.
      const next = others.find((m) => m.role === "owner") ?? others.find((m) => m.role === "admin") ?? others[0];
      plan.companiesHandedOver.push({ name: org.name, newOwner: next.name });
      plan.handovers.push({ orgId: org.id, userId: next.userId });
    }
  }
  return plan;
}

export async function deleteUser(userId: number, actingUserId: number) {
  const plan = await planUserDeletion(userId, actingUserId);
  await withTransaction(async (tx) => {
    for (const h of plan.handovers) {
      await tx.update(memberships).set({ role: "owner" }).where(and(eq(memberships.organizationId, h.orgId), eq(memberships.userId, h.userId)));
      await tx.update(organizations).set({ ownerUserId: h.userId }).where(eq(organizations.id, h.orgId));
    }
    if (plan.orgIdsToDelete.length) await tx.delete(organizations).where(inArray(organizations.id, plan.orgIdsToDelete));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await tx.delete(users).where(eq(users.id, userId));
  });
  const { orgIdsToDelete: _a, handovers: _b, ...summary } = plan;
  void _a;
  void _b;
  return summary;
}
