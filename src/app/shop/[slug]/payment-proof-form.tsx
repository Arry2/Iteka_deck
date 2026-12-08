"use client";

import { useRef, useState } from "react";
import { centsToInput, parseMoneyToCents } from "@/lib/format";
import { Field, inputClass, Spinner } from "@/components/ui";
import { shrink } from "@/components/image-uploader";

/**
 * "I've paid" — the customer sends a photo of the receipt and/or pastes the
 * MoMo or bank message. Staff check it before it counts towards the balance.
 */
export function PaymentProofForm({
  slug,
  kind,
  reference,
  token,
  balanceCents,
  money,
  instructions,
  payerName,
  onSent,
  onCancel,
}: {
  slug: string;
  kind: "order" | "booking";
  reference: string;
  /** Signed link from the confirmation screen (guests). Signed-in customers don't need it. */
  token?: string | null;
  balanceCents: number;
  money: (cents: number) => string;
  instructions?: string | null;
  payerName?: string;
  onSent: (amountCents: number) => void;
  onCancel?: () => void;
}) {
  const [amount, setAmount] = useState(centsToInput(balanceCents));
  const [method, setMethod] = useState<"mobile_money" | "bank" | "other">("mobile_money");
  const [transactionRef, setTransactionRef] = useState("");
  const [message, setMessage] = useState("");
  const [photo, setPhoto] = useState<{ dataUrl: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  async function pick(f: File | undefined) {
    if (!f) return;
    setError(null);
    try {
      const { dataUrl } = await shrink(f, 1400);
      setPhoto({ dataUrl, name: f.name });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read that photo.");
    }
  }

  async function send() {
    setError(null);
    const cents = parseMoneyToCents(amount);
    if (!cents || cents <= 0) return setError("Enter the amount you paid.");
    if (cents > balanceCents) return setError(`That's more than the balance (${money(balanceCents)}).`);
    if (!photo && !message.trim() && !transactionRef.trim()) return setError("Add a photo of the receipt, paste the payment message, or enter the transaction ID.");
    setBusy(true);
    try {
      const res = await fetch(`/api/shop/${slug}/payment-proof`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, reference, token: token ?? undefined, amount, method, transactionRef, message, photo: photo?.dataUrl, payerName }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't send it. Try again.");
      onSent(cents);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send it. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 text-left">
      {instructions ? (
        <div className="rounded-xl bg-white/70 p-3 text-xs leading-relaxed whitespace-pre-line text-slate-700 ring-1 ring-white">
          <p className="mb-1 font-bold text-slate-900">How to pay</p>
          {instructions}
        </div>
      ) : null}
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-900/5 p-1">
        {(
          [
            ["mobile_money", "📱 MoMo"],
            ["bank", "🏦 Bank"],
            ["other", "Other"],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setMethod(key)} className={`press rounded-lg py-2 text-xs font-semibold transition ${method === key ? "bg-white text-slate-900 shadow" : "text-slate-500"}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Amount you paid" hint={`balance ${money(balanceCents)}`}>
          <input className={inputClass} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <Field label="Transaction ID" hint="optional">
          <input className={inputClass} value={transactionRef} maxLength={80} onChange={(e) => setTransactionRef(e.target.value)} placeholder="e.g. 7812345678" autoComplete="off" />
        </Field>
      </div>
      <Field label={method === "mobile_money" ? "Paste the MoMo message" : "Paste the payment message"} hint="optional if you add a photo">
        <textarea
          className={`${inputClass} min-h-20 font-mono text-xs`}
          maxLength={2000}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={method === "mobile_money" ? "You have transferred 50,000 RWF to … Financial Transaction Id: …" : "Paste the confirmation text here"}
        />
      </Field>
      <div>
        <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void pick(e.target.files?.[0])} />
        {photo ? (
          <div className="flex items-center gap-3 rounded-xl bg-white/70 p-2 ring-1 ring-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo.dataUrl} alt="Receipt" className="size-14 rounded-lg object-cover" />
            <span className="min-w-0 flex-1 truncate text-xs text-slate-600">{photo.name}</span>
            <button type="button" className="rounded-lg px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-50" onClick={() => setPhoto(null)}>
              Remove
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => file.current?.click()} className="press w-full rounded-xl border-2 border-dashed border-slate-300 bg-white/50 px-3 py-3 text-sm font-semibold text-slate-600 hover:border-slate-400">
            📎 Add a photo or screenshot of the receipt
          </button>
        )}
      </div>
      {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
      <div className="flex gap-2">
        {onCancel ? (
          <button type="button" className="press flex-1 rounded-xl bg-white/70 py-2.5 text-sm font-semibold text-slate-700 ring-1 ring-white" onClick={onCancel}>
            Cancel
          </button>
        ) : null}
        <button type="button" className="brand-btn flex-1 justify-center py-2.5" onClick={() => void send()} disabled={busy}>
          {busy ? <Spinner /> : null}
          Send proof of payment
        </button>
      </div>
      <p className="text-center text-[11px] text-slate-400">We check every payment before confirming it. You&apos;ll get a message when it&apos;s approved.</p>
    </div>
  );
}

/** On a confirmation screen: "Already paid? Send proof" that opens the form. */
export function PayAheadBox(props: Omit<Parameters<typeof PaymentProofForm>[0], "onSent" | "onCancel">) {
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  if (sent !== null) {
    return (
      <p className="mt-5 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 ring-1 ring-emerald-100">
        ✓ Proof of {props.money(sent)} sent. We&apos;ll check it and let you know.
      </p>
    );
  }
  return open ? (
    <div className="mt-5 w-full">
      <PaymentProofForm {...props} onSent={setSent} onCancel={() => setOpen(false)} />
    </div>
  ) : (
    <button type="button" onClick={() => setOpen(true)} className="press mt-5 w-full rounded-xl bg-white/70 px-4 py-3 text-sm font-semibold text-slate-800 ring-1 ring-white hover:bg-white">
      💳 Paying now by MoMo or bank? Send proof of payment
    </button>
  );
}
