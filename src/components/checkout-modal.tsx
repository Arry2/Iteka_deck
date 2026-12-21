"use client";

import { UiIcon } from "@/components/icons";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Plan, PlanId } from "@/lib/plans";
import { formatMoney } from "@/lib/format";
import { api, ApiClientError } from "@/lib/client";
import {
  Badge,
  btn,
  Card,
  Field,
  inputClass,
  Spinner,
  useToast,
} from "@/components/ui";
import { momoAmount, type MomoOptions } from "@/lib/momo-markets";
import { fillUssd, rwfFor, ussdHref } from "@/lib/ussd";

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

/** The platform owner's MoMo Pay code / number for paying by USSD (null when not set up). */
export type UssdPay = { payCode: string | null; phone: string | null; name: string | null; usdRate: number; payUssd: string; phoneUssd: string };

type CheckoutResult = {
  ok: boolean;
  status: "succeeded" | "pending" | "failed" | "pending_review";
  localAmount?: string;
  requiresApproval?: boolean;
  paymentId?: number;
  reference?: string;
  message?: string;
  amountCents?: number;
  payout?: string;
  ownerNotified?: boolean;
  receiptSent?: boolean;
};


export function CheckoutModal({
  open,
  plan,
  cycle,
  momo,
  ussd = null,
  onClose,
  onDone,
}: {
  open: boolean;
  momo: MomoOptions;
  ussd?: UssdPay | null;
  plan: Plan | null;
  cycle: "monthly" | "yearly";
  onClose: () => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const toast = useToast();

  const [method, setMethod] = useState<"card" | "mtn_momo" | "momo_ussd">("card");
  const [ussdPhone, setUssdPhone] = useState("");
  const [txId, setTxId] = useState("");
  const [card, setCard] = useState({ cardName: "", cardNumber: "", expiry: "", cvc: "" });
  const [countryCode, setCountryCode] = useState(momo.markets[0]?.dialCode ?? "");
  const [localNumber, setLocalNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // MoMo pending state
  const [pending, setPending] = useState<{ paymentId: number; reference: string; amountCents: number } | null>(null);
  const [momoCode, setMomoCode] = useState("");
  const [checking, setChecking] = useState(false);

  // Final confirmation
  const [receipt, setReceipt] = useState<CheckoutResult | null>(null);

  if (!plan) return null;

  const price = cycle === "yearly" ? plan.yearlyCents : plan.monthlyCents;
  const fullPhone = `${countryCode}${localNumber.replace(/\D/g, "").replace(/^0+/, "")}`;
  const local = momoAmount(price, momo);
  const momoUsable = momo.mode !== "disabled" && momo.markets.length > 0;

  function reset() {
    setMethod("card");
    setCard({ cardName: "", cardNumber: "", expiry: "", cvc: "" });
    setLocalNumber("");
    setUssdPhone("");
    setTxId("");
    setError(null);
    setPending(null);
    setMomoCode("");
    setReceipt(null);
  }

  function close() {
    reset();
    onClose();
  }

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        plan: plan!.id,
        billingCycle: cycle,
        method,
      };
      if (method === "card") Object.assign(body, card);
      else if (method === "momo_ussd") Object.assign(body, { momoPhone: ussdPhone, transactionId: txId });
      else Object.assign(body, { momoPhone: fullPhone });

      const result = await api<CheckoutResult>("/api/subscription", { method: "POST", body });

      if (result.status === "pending_review") {
        setReceipt(result);
        toast.push({ title: "Payment sent for approval", description: result.message, tone: "success" });
        router.refresh();
        return;
      }

      if (result.status === "pending" && result.requiresApproval && result.paymentId) {
        setPending({
          paymentId: result.paymentId,
          reference: result.reference ?? "",
          amountCents: result.amountCents ?? price,
        });
        return;
      }

      // Succeeded
      setReceipt(result);
      toast.push({
        title: "Payment confirmed",
        description: `${plan!.name} plan active. Receipt emailed${
          result.ownerNotified ? " and the owner has been notified" : ""
        }.`,
        tone: "success",
      });
      onDone();
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Payment failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmMomo() {
    if (!pending) return;
    setChecking(true);
    setError(null);
    try {
      const result = await api<CheckoutResult>("/api/subscription", {
        method: "POST",
        body: {
          plan: plan!.id,
          billingCycle: cycle,
          method: "mtn_momo",
          momoPhone: fullPhone,
          momoCode,
          paymentId: pending.paymentId,
        },
      });

      if (result.status === "pending") {
        setError(result.message ?? "Still awaiting approval. Enter the code from your handset.");
        return;
      }

      setReceipt(result);
      toast.push({
        title: "Mobile money payment confirmed",
        description: `Funds are on their way to the owner. Receipt emailed.`,
        tone: "success",
      });
      onDone();
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not confirm the payment.");
    } finally {
      setChecking(false);
    }
  }

  /* ------------------------ sent for approval (MoMo code) ------------- */
  if (receipt?.status === "pending_review") {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={close} />
        <div className="animate-pop-in relative z-10 w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="bg-amber-500 px-6 py-7 text-center text-white">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-white/20 text-2xl">⏳</div>
            <h2 className="mt-4 text-xl font-semibold tracking-tight">Waiting for approval</h2>
            <p className="mt-1 text-sm text-amber-50">
              {receipt.localAmount ?? formatMoney(receipt.amountCents ?? price)} · {plan.name} plan
            </p>
          </div>
          <div className="space-y-3 p-6">
            <p className="text-sm text-slate-600">{receipt.message}</p>
            <div className="flex justify-between rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
              <span className="text-slate-500">Reference</span>
              <span className="tabular-nums font-semibold text-slate-900">{receipt.reference}</span>
            </div>
            <button type="button" className={`${btn.primary} w-full`} onClick={() => { close(); onDone(); }}>
              Done
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------ confirmation screen ------------------------ */
  if (receipt) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={close} />
        <div className="animate-pop-in relative z-10 w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="bg-emerald-500 px-6 py-7 text-center text-white">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-white/20 text-2xl">✓</div>
            <h2 className="mt-4 text-xl font-semibold tracking-tight">Payment confirmed</h2>
            <p className="mt-1 text-sm text-emerald-50">
              {formatMoney(receipt.amountCents ?? price)} · {plan.name} plan
            </p>
          </div>
          <div className="space-y-3 p-6">
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Receipt reference</span>
                <span className="tabular-nums font-semibold text-slate-900">{receipt.reference}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Plan activated</span>
                <span className="font-semibold text-emerald-600">{plan.name}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Receipt emailed to you</span>
                <Badge tone={receipt.receiptSent ? "emerald" : "amber"}>
                  {receipt.receiptSent ? "Sent" : "Queued"}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Owner notified of transfer</span>
                <Badge tone={receipt.ownerNotified ? "emerald" : "slate"}>
                  {receipt.ownerNotified ? "Notified" : "—"}
                </Badge>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Money to owner</span>
                <Badge tone={receipt.payout === "transferred" ? "emerald" : "indigo"}>
                  {receipt.payout === "transferred" ? "Transferred" : "Recorded"}
                </Badge>
              </div>
            </div>
            <Link href="/dashboard" className={`${btn.primary} w-full`} onClick={close}>
              Go to my dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------ MoMo approval step ------------------------ */
  if (pending) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={close} />
        <div className="animate-pop-in relative z-10 w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
          <div className="bg-amber-400 px-6 py-7 text-center text-white">
            <div className="mx-auto flex size-14 animate-pulse items-center justify-center rounded-full bg-white/20 text-2xl">
              <UiIcon name="phone" className="size-7" />
            </div>
            <h2 className="mt-4 text-xl font-semibold tracking-tight">Approve on your handset</h2>
            <p className="mt-1 text-sm text-amber-50">
              MTN sent a payment prompt to {fullPhone}
            </p>
          </div>
          <div className="space-y-4 p-6">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <p className="text-xs font-medium text-amber-800">Payment request</p>
              <p className="mt-1.5 text-2xl font-semibold text-amber-900">{formatMoney(pending.amountCents)}</p>
              <p className="mt-1 tabular-nums text-[11px] text-amber-700">Ref {pending.reference}</p>
            </div>

            <Field
              label="Approval code"
              hint="6 digits from your handset"
            >
              <input
                className={`${inputClass} text-center tabular-nums text-lg tracking-[0.4em]`}
                value={momoCode}
                onChange={(e) => setMomoCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="••••••"
                inputMode="numeric"
                autoFocus
              />
            </Field>

            <p className="text-[11px] leading-relaxed text-slate-400">
              Check your phone for the MTN prompt, then enter the approval code here. Sandbox tip: any 6-digit
              code works except <span className="tabular-nums">000000</span> (simulates a rejection).
            </p>

            {error ? (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
                {error}
              </p>
            ) : null}

            <button
              type="button"
              className={`${btn.primary} w-full`}
              onClick={() => void confirmMomo()}
              disabled={checking || momoCode.length !== 6}
            >
              {checking ? <Spinner /> : null}
              Confirm payment
            </button>
            <button type="button" className={`${btn.ghost} w-full`} onClick={close} disabled={checking}>
              Cancel this payment
            </button>
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------ method selection ------------------------ */
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" onClick={close} />
      <div className="animate-pop-in relative z-10 flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold tracking-tight text-slate-900">
              Pay for the {plan.name} plan
            </h3>
            <p className="mt-0.5 text-sm text-slate-500">
              {formatMoney(price)} billed {cycle === "yearly" ? "yearly" : "monthly"}
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close"
          >
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Method tabs */}
          <div className={`grid gap-2 ${ussd ? "grid-cols-3" : "grid-cols-2"}`}>
            {(
              [
                { id: "card", label: "Card", icon: "card", hint: "Visa / Mastercard" },
                { id: "mtn_momo", label: "MTN MoMo", icon: "phone", hint: "Mobile money" },
                ...(ussd ? ([{ id: "momo_ussd", label: "MoMo code", icon: "phone", hint: "Dial *182#" }] as const) : []),
              ] as const
            ).map((option) => (
              <button
                key={option.id}
                type="button"
                onClick={() => {
                  setMethod(option.id);
                  setError(null);
                }}
                className={`flex items-center gap-3 rounded-xl border-2 px-4 py-3 text-left transition ${
                  method === option.id
                    ? "border-indigo-500 bg-indigo-50/60"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <UiIcon name={option.icon} className="size-5 text-slate-600" />
                <span>
                  <span className="block text-sm font-semibold text-slate-900">{option.label}</span>
                  <span className="block text-[11px] text-slate-500">
                    {option.hint}
                  </span>
                </span>
              </button>
            ))}
          </div>

          {method === "momo_ussd" && ussd ? (
            <UssdSteps ussd={ussd} usdCents={price} phone={ussdPhone} setPhone={setUssdPhone} txId={txId} setTxId={setTxId} />
          ) : method === "card" ? (
            <div className="space-y-4">
              <Field label="Name on card">
                <input
                  className={inputClass}
                  value={card.cardName}
                  onChange={(e) => setCard({ ...card, cardName: e.target.value })}
                  placeholder="Dana Whitmore"
                  autoComplete="cc-name"
                />
              </Field>
              <Field label="Card number" hint="Test: 4242 4242 4242 4242">
                <input
                  className={`${inputClass} tabular-nums`}
                  value={card.cardNumber}
                  onChange={(e) => setCard({ ...card, cardNumber: e.target.value })}
                  placeholder="4242 4242 4242 4242"
                  inputMode="numeric"
                  autoComplete="cc-number"
                />
              </Field>
              <div className="grid grid-cols-2 gap-4">
                <Field label="Expiry" hint="MM/YY">
                  <input
                    className={`${inputClass} tabular-nums`}
                    value={card.expiry}
                    onChange={(e) => setCard({ ...card, expiry: e.target.value })}
                    placeholder="04/29"
                    autoComplete="cc-exp"
                  />
                </Field>
                <Field label="CVC">
                  <input
                    className={`${inputClass} tabular-nums`}
                    value={card.cvc}
                    onChange={(e) => setCard({ ...card, cvc: e.target.value })}
                    placeholder="123"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                  />
                </Field>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
                <p className="text-xs font-semibold text-amber-900">How MTN MoMo works</p>
                <ol className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-amber-800">
                  <li>1. We send a payment prompt to your MTN number.</li>
                  <li>2. You approve it with your MoMo PIN on the handset.</li>
                  <li>3. Enter the 6-digit approval code here to confirm.</li>
                </ol>
              </div>
              {!momoUsable ? (
                <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
                  {momo.reason ?? "Mobile money is not available right now."}
                </p>
              ) : null}
              <Field label="Country">
                <select
                  className={inputClass}
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  disabled={momo.markets.length <= 1}
                >
                  {momo.markets.map((m) => (
                    <option key={m.targetEnv} value={m.dialCode}>
                      {m.flag} {m.country} (+{m.dialCode})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Mobile money number">
                <div className="flex">
                  <span className="inline-flex items-center rounded-l-lg border border-r-0 border-slate-200 bg-slate-50 px-3 text-sm tabular-nums text-slate-500">
                    +{countryCode}
                  </span>
                  <input
                    className={`${inputClass} rounded-l-none tabular-nums`}
                    value={localNumber}
                    onChange={(e) => setLocalNumber(e.target.value.replace(/[^\d]/g, "").slice(0, 10))}
                    placeholder="7XX XXX XXX"
                    inputMode="numeric"
                  />
                </div>
              </Field>
              {momoUsable ? (
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm">
                  <span className="text-slate-500">You&apos;ll approve</span>
                  <span className="font-semibold text-slate-900">
                    {local.display}
                    {momo.currency !== "USD" ? (
                      <span className="ml-1.5 text-xs font-medium text-slate-400">≈ {formatMoney(price)}</span>
                    ) : null}
                  </span>
                </div>
              ) : null}
              {momo.mode === "sandbox" ? (
                <p className="text-[11px] text-slate-400">
                  Sandbox mode — no real money moves and no MTN prompt is sent. MTN&apos;s sandbox only accepts EUR.
                </p>
              ) : null}
            </div>
          )}

          <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
            <p className="text-xs font-medium text-indigo-700">You&apos;re unlocking</p>
            <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
              {plan.features
                .filter((f) => f.included)
                .map((f) => (
                  <li key={f.label} className="flex items-center gap-2 text-xs font-medium text-indigo-900">
                    <span className="flex size-4 items-center justify-center rounded-full bg-indigo-600 text-[9px] font-semibold text-white">
                      ✓
                    </span>
                    {f.label}
                  </li>
                ))}
            </ul>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <span className="text-sm font-semibold text-slate-700">Total due today</span>
            <span className="text-lg font-semibold text-slate-900">{formatMoney(price)}</span>
          </div>

          {error ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3.5">
          <button type="button" className={btn.outline} onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className={btn.primary}
            onClick={() => void pay()}
            disabled={
              busy ||
              (method === "card" && !card.cardNumber) ||
              (method === "mtn_momo" && (!momoUsable || localNumber.length < 6)) ||
              (method === "momo_ussd" && (ussdPhone.replace(/\D/g, "").length < 10 || txId.trim().length < 6))
            }
          >
            {busy ? <Spinner /> : null}
            {method === "card" ? `Pay ${formatMoney(price)}` : method === "momo_ussd" ? "I've paid · send for approval" : `Request ${local.display} from MoMo`}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Pay by dialling the owner's MoMo Pay code or number, then send the transaction ID. */
function UssdSteps({
  ussd,
  usdCents,
  phone,
  setPhone,
  txId,
  setTxId,
}: {
  ussd: UssdPay;
  usdCents: number;
  phone: string;
  setPhone: (v: string) => void;
  txId: string;
  setTxId: (v: string) => void;
}) {
  const rwf = rwfFor(usdCents, ussd.usdRate);
  const codes = [
    ussd.payCode ? { label: "MoMo Pay code", value: ussd.payCode, dial: fillUssd(ussd.payUssd, { code: ussd.payCode, amount: rwf }) } : null,
    ussd.phone ? { label: "MoMo number", value: ussd.phone, dial: fillUssd(ussd.phoneUssd, { phone: ussd.phone, amount: rwf }) } : null,
  ].filter((c): c is { label: string; value: string; dial: string } => Boolean(c));
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
        <p className="text-xs font-semibold text-amber-900">Pay with your MoMo phone</p>
        <ol className="mt-1.5 space-y-1 text-[11px] leading-relaxed text-amber-800">
          <li>1. Dial the code below (tap it on your phone) and send exactly the amount shown.</li>
          <li>2. MoMo sends you an SMS with a transaction ID.</li>
          <li>3. Type that ID here. Itekadeck checks it and switches on your plan.</li>
        </ol>
      </div>
      <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm">
        <span className="text-slate-500">Amount to send</span>
        <span className="text-lg font-semibold tabular-nums text-slate-900">{rwf.toLocaleString("en-US")} RWF</span>
      </div>
      <div className="grid gap-2">
        {codes.map((c) => (
          <a
            key={c.label}
            href={ussdHref(c.dial)}
            className="flex items-center justify-between gap-3 rounded-xl border-2 border-slate-200 px-4 py-3 transition hover:border-indigo-400"
          >
            <span>
              <span className="block text-[11px] font-medium text-slate-500">
                {c.label} {c.value}
                {ussd.name ? ` · ${ussd.name}` : ""}
              </span>
              <span className="block font-mono text-base font-semibold tracking-wide text-slate-900">{c.dial}</span>
            </span>
            <span className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white">Dial</span>
          </a>
        ))}
      </div>
      <Field label="The MoMo number you paid from">
        <input className={`${inputClass} tabular-nums`} type="tel" inputMode="numeric" placeholder="0788 123 456" value={phone} onChange={(e) => setPhone(e.target.value.slice(0, 16))} />
      </Field>
      <Field label="Transaction ID from the MoMo SMS">
        <input className={`${inputClass} font-mono`} placeholder="e.g. 12345678901" value={txId} onChange={(e) => setTxId(e.target.value.trim().slice(0, 30))} />
      </Field>
    </div>
  );
}
