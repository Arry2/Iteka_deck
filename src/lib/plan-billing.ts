/**
 * Switching a company's plan on or off. Shared by the subscription route (card / MoMo API)
 * and the owner's review of MoMo USSD payments. Server-only.
 */
import { desc, eq } from "drizzle-orm";
import { organizations, subscriptions } from "@/db/schema";
import { withTransaction } from "@/db/crud";
import type { PlanId } from "@/lib/plans";

export async function setOrgPlan(
  orgId: number,
  userId: number,
  values: { plan: PlanId; status: string; billingCycle: "monthly" | "yearly"; currentPeriodEnd: Date | null; grantedByOwner?: boolean },
) {
  await withTransaction(async (tx) => {
    const [existing] = await tx
      .select({ id: subscriptions.id })
      .from(subscriptions)
      .where(eq(subscriptions.organizationId, orgId))
      .orderBy(desc(subscriptions.updatedAt))
      .limit(1);
    const row = { ...values, grantedByOwner: values.grantedByOwner ?? false, userId, updatedAt: new Date() };
    if (existing) {
      await tx.update(subscriptions).set(row).where(eq(subscriptions.id, existing.id));
    } else {
      await tx.insert(subscriptions).values({ organizationId: orgId, ...row });
    }
    await tx.update(organizations).set({ plan: values.plan }).where(eq(organizations.id, orgId));
  });
}

/** End of a paid period that starts now. */
export function periodEndFrom(cycle: "monthly" | "yearly", from = new Date()) {
  const end = new Date(from);
  if (cycle === "yearly") end.setFullYear(end.getFullYear() + 1);
  else end.setMonth(end.getMonth() + 1);
  return end;
}
