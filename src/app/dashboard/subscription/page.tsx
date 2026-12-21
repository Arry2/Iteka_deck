import { getPageSession } from "@/lib/page-session";
import { getPlanUsage, getSubscriptionData } from "@/lib/queries";
import { PLANS } from "@/lib/plans";
import { SubscriptionClient } from "./subscription-client";
import { momoOptions } from "@/lib/payments";
import { db } from "@/db";
import { organizations } from "@/db/schema";
import { eq } from "drizzle-orm";
import { activeDiscount, getPlatform, quotePlan } from "@/lib/platform";

export const dynamic = "force-dynamic";

export default async function SubscriptionPage() {
  const session = await getPageSession();
  if (!session) return null;

  const [{ subscription, history }, usage, platform, [orgRow]] = await Promise.all([
    getSubscriptionData(session.org.id),
    getPlanUsage(session.org.id),
    getPlatform(),
    db
      .select({ discountPercent: organizations.discountPercent, discountEndsAt: organizations.discountEndsAt, discountNote: organizations.discountNote })
      .from(organizations)
      .where(eq(organizations.id, session.org.id))
      .limit(1),
  ]);
  // Prices are set by the platform owner; this company may also have a discount.
  const discount = orgRow ? activeDiscount(orgRow) : null;
  const price = (id: keyof typeof PLANS, cycle: "monthly" | "yearly") => quotePlan(platform.prices, id, cycle, discount);

  return (
    <SubscriptionClient
      currentPlan={session.entitlements.plan}
      status={session.entitlements.status}
      grantedByOwner={session.entitlements.grantedByOwner}
      currentPeriodEnd={session.entitlements.currentPeriodEnd}
      isOwner={session.entitlements.isOwner}
      momo={momoOptions()}
      ussd={
        platform.momo.enabled
          ? { payCode: platform.momo.payCode, phone: platform.momo.phone, name: platform.momo.name, usdRate: platform.momo.usdRate, payUssd: platform.momo.payUssd, phoneUssd: platform.momo.phoneUssd }
          : null
      }
      canManageBilling={session.org.id > 0 && ["owner", "admin"].includes(session.org.role)}
      billingCycle={subscription?.billingCycle ?? "monthly"}
      discount={discount ? { percent: discount.percent, endsAt: discount.endsAt, note: discount.note } : null}
      usage={usage}
      history={history.map((payment) => ({
        id: payment.id,
        plan: payment.plan,
        billingCycle: payment.billingCycle,
        amountCents: payment.amountCents,
        status: payment.status,
        method: payment.method,
        cardLast4: payment.cardLast4,
        reference: payment.reference,
        createdAt: payment.createdAt,
      }))}
      plans={Object.values(PLANS).map((plan) => ({
        id: plan.id,
        name: plan.name,
        tagline: plan.tagline,
        monthlyCents: price(plan.id, "monthly").cents,
        yearlyCents: price(plan.id, "yearly").cents,
        listMonthlyCents: price(plan.id, "monthly").listCents,
        listYearlyCents: price(plan.id, "yearly").listCents,
        highlight: plan.highlight,
        badge: plan.badge,
        limits: plan.limits,
        features: plan.features,
        modules: plan.modules,
      }))}
    />
  );
}
