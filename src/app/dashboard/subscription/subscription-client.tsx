"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Plan, PlanId } from "@/lib/plans";
import { formatDate, formatMoney, statusTone, titleize } from "@/lib/format";
import { api } from "@/lib/client";
import {
  Badge,
  btn,
  Card,
  ConfirmDialog,
  EmptyState,
  SectionHeader,
  Spinner,
  useToast,
} from "@/components/ui";
import { CheckoutModal, type UssdPay } from "@/components/checkout-modal";
import type { MomoOptions } from "@/lib/momo-markets";

type PaymentRow = {
  id: number;
  plan: string;
  billingCycle: string;
  amountCents: number;
  status: string;
  method: string;
  cardLast4: string | null;
  reference: string;
  createdAt: Date;
};

export function SubscriptionClient({
  currentPlan,
  status,
  grantedByOwner,
  currentPeriodEnd,
  isOwner,
  canManageBilling,
  momo,
  ussd = null,
  billingCycle,
  usage,
  history,
  plans,
  discount,
}: {
  currentPlan: PlanId;
  status: string;
  grantedByOwner: boolean;
  currentPeriodEnd: Date | null;
  isOwner: boolean;
  /** Only organisation owners/admins can change the plan. */
  canManageBilling: boolean;
  /** Mobile-money countries, currency and rate for the checkout. */
  momo: MomoOptions;
  ussd?: UssdPay | null;
  billingCycle: string;
  usage: { products: number; customers: number; salesPerMonth: number };
  history: PaymentRow[];
  plans: Plan[];
  discount: { percent: number; endsAt: Date | string | null; note: string | null } | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [cycle, setCycle] = useState<"monthly" | "yearly">(billingCycle === "yearly" ? "yearly" : "monthly");
  const [checkout, setCheckout] = useState<Plan | null>(null);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  function handleCheckoutDone() {
    setCheckout(null);
  }

  async function cancel() {
    setCancelling(true);
    try {
      await api("/api/subscription", { method: "DELETE" });
      toast.push({ title: "Subscription canceled", description: "You're back on the Starter plan.", tone: "info" });
      setCancelOpen(false);
      router.refresh();
    } catch {
      toast.push({ title: "Could not cancel", tone: "error" });
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Plan & billing</h1>
        <p className="mt-1.5 text-sm text-slate-500">
          Upgrade for purchase orders, stock adjustments, reports and team seats.
        </p>
      </header>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div>
            <div className="flex items-center gap-2">
              <p className="text-xs font-medium text-slate-400">Current plan</p>
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(status)}`}>
                {titleize(status)}
              </span>
            </div>
            <p className="mt-1.5 text-2xl font-semibold tracking-tight text-slate-900">
              {plans.find((p) => p.id === currentPlan)?.name ?? "Starter"}
            </p>
            <p className="mt-1 text-sm text-slate-500">
              {isOwner
                ? "Platform owner accounts always have full access to every module."
                : currentPlan === "free"
                  ? "You're on the free Starter plan."
                  : grantedByOwner
                    ? currentPeriodEnd
                      ? `A gift from Itekadeck — free until ${formatDate(currentPeriodEnd)}, then back to Starter unless you upgrade.`
                      : "Granted by Itekadeck — no payment required."
                    : currentPeriodEnd
                      ? `Renews ${formatDate(currentPeriodEnd)}`
                      : "Active subscription"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!canManageBilling && !isOwner ? (
              <p className="max-w-xs text-xs text-slate-500">Only your organisation&apos;s owner or admins can change the plan.</p>
            ) : null}
            {canManageBilling && currentPlan !== "free" && !isOwner && !grantedByOwner ? (
              <button type="button" className={btn.outline} onClick={() => setCancelOpen(true)}>
                Cancel subscription
              </button>
            ) : null}
            {canManageBilling && !isOwner ? (
              <button
                type="button"
                className={btn.primary}
                onClick={() => setCheckout(plans.find((p) => p.id !== currentPlan && p.id !== "free") ?? plans[1])}
              >
                Change plan
              </button>
            ) : null}
          </div>
        </div>

        <div className="mt-6 grid gap-4 border-t border-slate-100 pt-5 sm:grid-cols-3">
          {[
            { label: "Products", used: usage.products, limit: plans.find((p) => p.id === currentPlan)?.limits.products ?? 0 },
            { label: "Customers", used: usage.customers, limit: plans.find((p) => p.id === currentPlan)?.limits.customers ?? 0 },
            {
              label: "Sales this month",
              used: usage.salesPerMonth,
              limit: plans.find((p) => p.id === currentPlan)?.limits.salesPerMonth ?? 0,
            },
          ].map((row) => {
            const pct = row.limit > 0 ? Math.min(100, (row.used / row.limit) * 100) : 0;
            return (
              <div key={row.label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex items-baseline justify-between">
                  <p className="text-xs font-medium text-slate-400">{row.label}</p>
                  <p className="tabular-nums text-xs text-slate-500">
                    {row.used} / {row.limit >= 100000 ? "∞" : row.limit.toLocaleString("en-US")}
                  </p>
                </div>
                <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full ${pct > 85 ? "bg-rose-500" : "bg-indigo-500"}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionHeader title="Available plans" description="Switch any time — changes apply immediately." />
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {(["monthly", "yearly"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setCycle(option)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  cycle === option ? "bg-slate-900 text-white" : "text-slate-500 hover:bg-slate-100"
                }`}
              >
                {option === "yearly" ? "Yearly · save 20%" : "Monthly"}
              </button>
            ))}
          </div>
        </div>

        {discount ? (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <strong>{discount.percent}% off</strong> every paid plan, from Itekadeck
            {discount.endsAt ? ` — until ${formatDate(discount.endsAt)}` : ""}.{discount.note ? ` ${discount.note}` : ""}
          </div>
        ) : null}

        <div className="mt-5 grid gap-5 lg:grid-cols-3">
          {plans.map((plan) => {
            const price = cycle === "yearly" ? plan.yearlyCents : plan.monthlyCents;
            const list = (cycle === "yearly" ? plan.listYearlyCents : plan.listMonthlyCents) ?? price;
            const isCurrent = plan.id === currentPlan;
            return (
              <div
                key={plan.id}
                className={`relative flex flex-col rounded-xl border bg-white p-6 shadow-sm ${
                  isCurrent ? "border-indigo-400 ring-2 ring-indigo-100" : plan.highlight ? "border-indigo-200" : "border-slate-200"
                }`}
              >
                {isCurrent ? (
                  <span className="absolute -top-3 left-6 rounded-full bg-indigo-600 px-3 py-1 text-[11px] font-semibold text-white">
                    Current plan
                  </span>
                ) : plan.badge ? (
                  <span className="absolute -top-3 left-6 rounded-full bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white">
                    {plan.badge}
                  </span>
                ) : null}
                <h3 className="text-lg font-semibold tracking-tight text-slate-900">{plan.name}</h3>
                <p className="mt-1 text-sm text-slate-500">{plan.tagline}</p>
                <p className="mt-5 flex items-baseline gap-1">
                  <span className="text-4xl font-semibold tracking-tight text-slate-900">
                    {price === 0 ? "$0" : formatMoney(price).replace(".00", "")}
                  </span>
                  <span className="text-sm font-medium text-slate-500">
                    / {cycle === "yearly" ? "year" : "month"}
                  </span>
                  {list > price ? (
                    <span className="ml-1 text-sm font-semibold text-slate-400 line-through">{formatMoney(list).replace(".00", "")}</span>
                  ) : null}
                </p>
                <ul className="mt-6 flex-1 space-y-2.5">
                  {plan.features.map((feature) => (
                    <li key={feature.label} className="flex items-start gap-2.5 text-sm">
                      <span
                        className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold ${
                          feature.included ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-400"
                        }`}
                      >
                        {feature.included ? "✓" : "—"}
                      </span>
                      <span className={feature.included ? "text-slate-700" : "text-slate-400 line-through"}>
                        {feature.label}
                      </span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  disabled={isCurrent || isOwner || !canManageBilling}
                  onClick={() => (plan.id === "free" ? setCancelOpen(true) : setCheckout(plan))}
                  className={`mt-6 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ${
                    isCurrent
                      ? "border border-slate-200 bg-slate-50 text-slate-500"
                      : plan.highlight
                        ? "bg-indigo-600 text-white shadow-md shadow-indigo-600/25 hover:from-indigo-500 hover:to-violet-500"
                        : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  {isCurrent ? "Current plan" : isOwner ? "Owner — full access" : !canManageBilling ? "Ask an admin" : plan.id === "free" ? "Downgrade to Starter" : `Choose ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <Card padded={false}>
        <div className="px-5 py-4">
          <SectionHeader title="Payment history" description="Every charge on this workspace." />
        </div>
        {history.length === 0 ? (
          <EmptyState
            icon="💳"
            title="No payments yet"
            description="Upgrade to a paid plan and your receipts will appear here."
          />
        ) : (
          <div className="overflow-x-auto border-t border-slate-100">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Reference</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Plan</th>
                  <th className="px-3 py-3">Method</th>
                  <th className="px-3 py-3 text-right">Amount</th>
                  <th className="px-5 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((payment) => (
                  <tr key={payment.id}>
                    <td className="px-5 py-3.5 tabular-nums text-xs font-semibold text-slate-700">{payment.reference}</td>
                    <td className="px-3 py-3.5 text-xs text-slate-500">{formatDate(payment.createdAt)}</td>
                    <td className="px-3 py-3.5">
                      <Badge tone="indigo">{titleize(payment.plan)}</Badge>
                      <span className="ml-2 text-[11px] text-slate-400">{payment.billingCycle}</span>
                    </td>
                    <td className="px-3 py-3.5 text-xs text-slate-600">
                      {payment.method === "momo_ussd" ? "MoMo code" : payment.method === "mtn_momo" ? "MTN MoMo" : titleize(payment.method)}
                      {payment.cardLast4 ? ` •••• ${payment.cardLast4}` : ""}
                    </td>
                    <td className="px-3 py-3.5 text-right font-semibold text-slate-900">
                      {formatMoney(payment.amountCents)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(payment.status)}`}
                      >
                        {payment.status === "pending_review" ? "Waiting for approval" : titleize(payment.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CheckoutModal
        open={Boolean(checkout)}
        plan={checkout}
        cycle={cycle}
        momo={momo}
        ussd={ussd}
        onClose={() => setCheckout(null)}
        onDone={handleCheckoutDone}
      />

      <ConfirmDialog
        open={cancelOpen}
        title="Cancel subscription?"
        message="You'll drop back to the free Starter plan immediately. Purchase orders and stock adjustments become read-only, and you'll be limited to 15 products."
        confirmLabel="Cancel plan"
        busy={cancelling}
        onCancel={() => setCancelOpen(false)}
        onConfirm={() => void cancel()}
      />
    </div>
  );
}
