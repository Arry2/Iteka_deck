"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatDateTime, formatMoney, titleize } from "@/lib/format";
import { api } from "@/lib/client";
import {
  Badge,
  btn,
  Card,
  EmptyState,
  Field,
  inputClass,
  SectionHeader,
  Spinner,
  useToast,
} from "@/components/ui";

type PayoutRow = {
  id: number;
  amountCents: number;
  currency: string;
  method: string;
  destinationLabel: string;
  destinationDetail: string;
  status: string;
  provider: string;
  providerReference: string | null;
  ownerNotifiedAt: Date | null;
  transferredAt: Date | null;
  createdAt: Date;
  payerPhone: string | null;
  paymentReference: string | null;
};

type Account = {
  id: number;
  type: string;
  label: string;
  momoPhone: string | null;
  momoAccountName: string | null;
  bankName: string | null;
  bankAccount: string | null;
  isDefault: boolean;
};

type OutboxRow = {
  id: number;
  toEmail: string;
  toName: string | null;
  subject: string;
  template: string;
  text: string;
  status: string;
  errorMessage: string | null;
  createdAt: Date;
};

export function PayoutsClient({
  initialPayouts,
  initialAccounts,
  initialOutbox,
  totals,
  mailerMode,
  providers,
}: {
  initialPayouts: PayoutRow[];
  initialAccounts: Account[];
  initialOutbox: OutboxRow[];
  totals: { grossCents: number; payoutCount: number; transferredCents: number; pendingCents: number };
  mailerMode: "smtp" | "capture";
  providers: Array<{ method: string; live: boolean; label: string; reason: string }>;
}) {
  const router = useRouter();
  const toast = useToast();

  const [tab, setTab] = useState<"transfers" | "destinations" | "outbox">("transfers");
  const [payouts, setPayouts] = useState(initialPayouts);
  const [accounts, setAccounts] = useState(initialAccounts);
  const [outbox, setOutbox] = useState(initialOutbox);
  const [openEmail, setOpenEmail] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    type: "mtn_momo",
    label: "",
    momoPhone: "",
    momoAccountName: "",
    bankName: "",
    bankAccount: "",
  });

  async function addDestination() {
    setSaving(true);
    setError(null);
    try {
      const result = await api<{ account: Account }>("/api/payouts", { method: "POST", body: form });
      setAccounts((prev) => [result.account, ...prev.map((a) => ({ ...a, isDefault: false }))]);
      setShowForm(false);
      setForm({ type: "mtn_momo", label: "", momoPhone: "", momoAccountName: "", bankName: "", bankAccount: "" });
      toast.push({ title: "Payout destination added", tone: "success" });
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the destination.");
    } finally {
      setSaving(false);
    }
  }

  async function makeDefault(accountId: number) {
    const snapshot = accounts;
    setAccounts((prev) => prev.map((a) => ({ ...a, isDefault: a.id === accountId })));
    try {
      await api("/api/payouts", { method: "PATCH", body: { accountId } });
      toast.push({ title: "Default payout destination updated", tone: "success" });
      router.refresh();
    } catch {
      setAccounts(snapshot);
      toast.push({ title: "Could not update the default", tone: "error" });
    }
  }

  const momoProvider = providers.find((p) => p.method === "mtn_momo");
  const cardProvider = providers.find((p) => p.method === "card");

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Billing</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Payouts</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Where subscription money lands, and every notification that was sent.
          </p>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Gross revenue", value: formatMoney(totals.grossCents) },
          { label: "Transferred to you", value: formatMoney(totals.transferredCents) },
          { label: "Awaiting settlement", value: formatMoney(totals.pendingCents) },
          { label: "Payout events", value: String(totals.payoutCount) },
        ].map((stat) => (
          <Card key={stat.label}>
            <p className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">{stat.label}</p>
            <p className="mt-2 text-2xl font-black tracking-tight text-slate-900">{stat.value}</p>
          </Card>
        ))}
      </div>

      <Card>
        <SectionHeader
          title="Integration status"
          description="Real providers activate automatically when their keys are present."
        />
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {[
            {
              label: "Email delivery",
              live: mailerMode === "smtp",
              detail:
                mailerMode === "smtp"
                  ? "SMTP configured — emails are delivered"
                  : "Capture mode — set SMTP_HOST/SMTP_USER/SMTP_PASSWORD",
            },
            { label: cardProvider?.label ?? "Card", live: Boolean(cardProvider?.live), detail: cardProvider?.reason ?? "" },
            { label: momoProvider?.label ?? "MTN MoMo", live: Boolean(momoProvider?.live), detail: momoProvider?.reason ?? "" },
          ].map((item) => (
            <div key={item.label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-slate-900">{item.label}</p>
                <Badge tone={item.live ? "emerald" : item.detail.startsWith("Disabled") ? "rose" : "amber"}>
                  {item.live ? "Live" : item.detail.startsWith("Disabled") ? "Disabled" : "Sandbox"}
                </Badge>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{item.detail}</p>
            </div>
          ))}
        </div>
      </Card>

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {[
              { value: "transfers", label: `Transfers (${payouts.length})` },
              { value: "destinations", label: "Destinations" },
              { value: "outbox", label: `Email outbox (${outbox.length})` },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setTab(option.value as "transfers" | "destinations" | "outbox")}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                  tab === option.value
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {tab === "destinations" ? (
            <button type="button" className={`${btn.tiny} ml-auto`} onClick={() => setShowForm((v) => !v)}>
              {showForm ? "Close" : "+ Add destination"}
            </button>
          ) : null}
        </div>

        {/* ---------------- Transfers ---------------- */}
        {tab === "transfers" ? (
          payouts.length === 0 ? (
            <EmptyState
              icon="💰"
              title="No payouts yet"
              description="When a customer pays for a plan, the transfer to your account is recorded here and you're emailed."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead>
                  <tr className="bg-slate-50/60 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                    <th className="px-5 py-3">Payment</th>
                    <th className="px-3 py-3">Destination</th>
                    <th className="px-3 py-3 text-right">Amount</th>
                    <th className="px-3 py-3">Transfer</th>
                    <th className="px-3 py-3">You were emailed</th>
                    <th className="px-5 py-3">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {payouts.map((payout) => (
                    <tr key={payout.id} className="transition hover:bg-slate-50/80">
                      <td className="px-5 py-3.5">
                        <p className="font-mono text-xs font-bold text-slate-700">
                          {payout.paymentReference ?? "—"}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {payout.payerPhone ? `MoMo ${payout.payerPhone}` : "Card payment"}
                        </p>
                      </td>
                      <td className="px-3 py-3.5">
                        <p className="font-semibold text-slate-800">{payout.destinationLabel}</p>
                        <p className="font-mono text-[11px] text-slate-400">{payout.destinationDetail}</p>
                      </td>
                      <td className="px-3 py-3.5 text-right font-bold text-slate-900">
                        {formatMoney(payout.amountCents)}
                      </td>
                      <td className="px-3 py-3.5">
                        <Badge
                          tone={
                            payout.status === "transferred" ? "emerald" : payout.status === "failed" ? "rose" : "indigo"
                          }
                        >
                          {titleize(payout.status)}
                        </Badge>
                        {payout.providerReference ? (
                          <p className="mt-1 font-mono text-[10px] text-slate-400">
                            {payout.providerReference.slice(0, 18)}…
                          </p>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5">
                        {payout.ownerNotifiedAt ? (
                          <Badge tone="emerald">Notified</Badge>
                        ) : (
                          <Badge tone="slate">—</Badge>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-xs text-slate-500">{formatDateTime(payout.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : null}

        {/* ---------------- Destinations ---------------- */}
        {tab === "destinations" ? (
          <div className="space-y-5 p-5">
            {showForm ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <SectionHeader title="Add a payout destination" description="Where money from subscriptions should go." />
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <Field label="Type">
                    <select
                      className={inputClass}
                      value={form.type}
                      onChange={(e) => setForm({ ...form, type: e.target.value })}
                    >
                      <option value="mtn_momo">MTN Mobile Money</option>
                      <option value="bank">Bank account</option>
                    </select>
                  </Field>
                  <Field label="Label">
                    <input
                      className={inputClass}
                      value={form.label}
                      onChange={(e) => setForm({ ...form, label: e.target.value })}
                      placeholder="MTN MoMo — Victoria"
                    />
                  </Field>
                  {form.type === "mtn_momo" ? (
                    <>
                      <Field label="Mobile money number">
                        <input
                          className={`${inputClass} font-mono`}
                          value={form.momoPhone}
                          onChange={(e) => setForm({ ...form, momoPhone: e.target.value })}
                          placeholder="256772123456"
                        />
                      </Field>
                      <Field label="Account name" hint="Optional">
                        <input
                          className={inputClass}
                          value={form.momoAccountName}
                          onChange={(e) => setForm({ ...form, momoAccountName: e.target.value })}
                          placeholder="Victoria Okafor"
                        />
                      </Field>
                    </>
                  ) : (
                    <>
                      <Field label="Bank name">
                        <input
                          className={inputClass}
                          value={form.bankName}
                          onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                          placeholder="Equity Bank"
                        />
                      </Field>
                      <Field label="Account number">
                        <input
                          className={`${inputClass} font-mono`}
                          value={form.bankAccount}
                          onChange={(e) => setForm({ ...form, bankAccount: e.target.value })}
                          placeholder="0123456789"
                        />
                      </Field>
                    </>
                  )}
                </div>
                {error ? (
                  <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
                    {error}
                  </p>
                ) : null}
                <div className="mt-4 flex justify-end gap-2">
                  <button type="button" className={btn.outline} onClick={() => setShowForm(false)} disabled={saving}>
                    Cancel
                  </button>
                  <button type="button" className={btn.accent} onClick={() => void addDestination()} disabled={saving}>
                    {saving ? <Spinner /> : null}
                    Save destination
                  </button>
                </div>
              </div>
            ) : null}

            {accounts.length === 0 ? (
              <EmptyState
                icon="🏦"
                title="No payout destination"
                description="Add an MTN MoMo wallet or bank account so subscription money has somewhere to go."
                action={
                  <button type="button" className={btn.accent} onClick={() => setShowForm(true)}>
                    Add destination
                  </button>
                }
              />
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {accounts.map((account) => (
                  <div
                    key={account.id}
                    className={`rounded-xl border p-4 ${
                      account.isDefault ? "border-indigo-300 bg-indigo-50/40" : "border-slate-200 bg-white"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                          <span>{account.type === "mtn_momo" ? "📱" : "🏦"}</span>
                          <span className="truncate">{account.label}</span>
                        </p>
                        <p className="mt-1 font-mono text-xs text-slate-500">
                          {account.type === "mtn_momo" ? account.momoPhone : account.bankAccount}
                        </p>
                        {account.type === "bank" && account.bankName ? (
                          <p className="mt-0.5 text-[11px] text-slate-400">{account.bankName}</p>
                        ) : null}
                        {account.momoAccountName ? (
                          <p className="mt-0.5 text-[11px] text-slate-400">{account.momoAccountName}</p>
                        ) : null}
                      </div>
                      {account.isDefault ? <Badge tone="indigo">Default</Badge> : null}
                    </div>
                    {!account.isDefault ? (
                      <button
                        type="button"
                        className={`${btn.tiny} mt-3`}
                        onClick={() => void makeDefault(account.id)}
                      >
                        Make default
                      </button>
                    ) : (
                      <p className="mt-3 text-[11px] text-indigo-600">
                        Subscription money is sent here.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* ---------------- Outbox ---------------- */}
        {tab === "outbox" ? (
          outbox.length === 0 ? (
            <EmptyState
              icon="📬"
              title="No emails sent yet"
              description="Verification links, payment receipts and payout notifications will all appear here."
            />
          ) : (
            <div className="divide-y divide-slate-100">
              <div className="flex items-center gap-2 bg-amber-50/70 px-5 py-2.5">
                <span className="text-xs">ℹ️</span>
                <p className="text-[11px] text-amber-800">
                  {mailerMode === "smtp"
                    ? "SMTP is configured — these messages were delivered for real."
                    : "Capture mode — no SMTP configured, so messages are stored here instead of being sent. Set SMTP_HOST, SMTP_USER and SMTP_PASSWORD to deliver them."}
                </p>
              </div>
              {outbox.map((email) => (
                <div key={email.id} className="px-5 py-3.5">
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 text-left"
                    onClick={() => setOpenEmail(openEmail === email.id ? null : email.id)}
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-xs">
                      {email.template === "payout_notification"
                        ? "💰"
                        : email.template === "payment_receipt"
                          ? "🧾"
                          : email.template === "verify_email"
                            ? "✉️"
                            : "⚠️"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">{email.subject}</p>
                      <p className="truncate text-[11px] text-slate-400">
                        to {email.toEmail} · {formatDateTime(email.createdAt)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        email.status === "sent" ? "emerald" : email.status === "failed" ? "rose" : "amber"
                      }
                    >
                      {titleize(email.status)}
                    </Badge>
                  </button>
                  {openEmail === email.id ? (
                    <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                      <pre className="max-h-64 overflow-auto text-[11px] leading-relaxed whitespace-pre-wrap text-slate-600">
                        {email.text}
                      </pre>
                      {email.errorMessage ? (
                        <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] text-rose-700">
                          {email.errorMessage}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )
        ) : null}
      </Card>
    </div>
  );
}
