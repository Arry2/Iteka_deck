"use client";

import { waLink } from "@/lib/whatsapp";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Storefront } from "@/lib/shop";
import type { TrackView } from "@/lib/tracking";
import { formatDateTime, formatMoney } from "@/lib/format";
import { Field, inputClass, Spinner } from "@/components/ui";
import { LiquidBackground } from "@/components/liquid";
import { PoweredBy } from "@/components/support";
import { brandStyle, StoreHeader, useShopper } from "../store-chrome";
import { PaymentProofForm } from "../payment-proof-form";

const PROOF_TEXT: Record<string, string> = {
  pending: "Your proof of payment is waiting to be checked.",
  approved: "Your last proof of payment was approved.",
  rejected: "Your last proof of payment wasn't confirmed",
};

export function TrackClient({ shop, initialRef, initialToken }: { shop: Storefront; initialRef: string | null; initialToken: string | null }) {
  const [shopper] = useShopper(shop.org.slug);
  const money = (c: number) => formatMoney(c, shop.org.currency);
  const [view, setView] = useState<TrackView | null>(null);
  const [loading, setLoading] = useState(Boolean(initialRef && initialToken));
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ reference: initialRef ?? "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [paying, setPaying] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(
    async (ref: string, token: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/shop/${shop.org.slug}/track?${new URLSearchParams({ ref, t: token })}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Couldn't load it.");
        setView(data.view);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't load it.");
      } finally {
        setLoading(false);
      }
    },
    [shop.org.slug],
  );

  useEffect(() => {
    if (!initialRef || !initialToken) return;
    const frame = window.requestAnimationFrame(() => void load(initialRef, initialToken));
    return () => window.cancelAnimationFrame(frame);
  }, [initialRef, initialToken, load]);

  async function lookUp(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/shop/${shop.org.slug}/track`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't find it.");
      setView(data.view);
      // Keep the private link in the address bar so a refresh or bookmark works.
      window.history.replaceState(null, "", `/shop/${shop.org.slug}/track?ref=${encodeURIComponent(data.view.reference)}&t=${data.view.token}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't find it.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmReceived() {
    if (!view) return;
    setConfirming(true);
    setError(null);
    try {
      const res = await fetch(`/api/shop/${shop.org.slug}/track/confirm`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ref: view.reference, t: view.token }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't confirm it.");
      await load(view.reference, view.token);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't confirm it.");
    } finally {
      setConfirming(false);
    }
  }

  const tone = view?.state === "stopped" ? "bg-rose-50 text-rose-700 ring-rose-200" : view?.state === "done" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : "bg-amber-50 text-amber-800 ring-amber-200";
  const pct = view && view.totalCents > 0 ? Math.round((view.paidCents / view.totalCents) * 100) : 0;

  return (
    <div className="min-h-screen" style={brandStyle(shop)}>
      <LiquidBackground />
      <StoreHeader
        shop={shop}
        shopper={shopper}
        nav={
          <Link href={`/shop/${shop.org.slug}`} className="rounded-lg px-3 py-1.5 transition hover:bg-white/70 hover:text-slate-900">
            ← Back to the shop
          </Link>
        }
      />
      <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
        <p className="brand-text text-xs font-bold tracking-widest uppercase">Track</p>
        <h1 className="mt-1 text-3xl font-black tracking-tight text-slate-900">Your order or booking</h1>

        {loading ? (
          <div className="glass mt-6 flex items-center justify-center gap-2 rounded-3xl p-10 text-sm text-slate-500">
            <Spinner /> Loading…
          </div>
        ) : view ? (
          <section className="mt-6 space-y-4" data-no-reveal>
            <div className="glass rounded-3xl p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-slate-500">Hi {view.firstName} — {view.kind === "order" ? "order" : "booking"} number</p>
                  <p className="font-mono text-xl font-black text-slate-900">{view.reference}</p>
                  <p className="text-xs text-slate-500">Placed {formatDateTime(view.placedAt)}</p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ${tone}`}>{view.statusLabel}</span>
              </div>
              <p className="mt-3 text-sm text-slate-700">{view.statusNote}</p>

              {view.state !== "stopped" ? (
                <ol className="mt-5 flex items-start" aria-label="Progress">
                  {view.steps.map((s, i) => (
                    <li key={s.key} className="relative flex flex-1 flex-col items-center text-center">
                      {i > 0 ? <span className={`absolute top-3 right-1/2 h-0.5 w-full ${s.done || s.current ? "bg-[var(--brand)]" : "bg-slate-200"}`} aria-hidden /> : null}
                      <span
                        className={`relative z-10 flex size-6 items-center justify-center rounded-full text-[11px] font-black ${
                          s.done ? "bg-[var(--brand)] text-white" : s.current ? "bg-white text-[var(--brand)] ring-2 ring-[var(--brand)]" : "bg-slate-200 text-slate-500"
                        }`}
                      >
                        {s.done ? "✓" : i + 1}
                      </span>
                      <span className={`mt-1.5 text-[11px] font-semibold ${s.current ? "text-slate-900" : "text-slate-500"}`}>{s.label}</span>
                    </li>
                  ))}
                </ol>
              ) : null}
            </div>

            <div className="glass rounded-3xl p-5 sm:p-6">
              <h2 className="text-sm font-bold text-slate-900">{view.kind === "order" ? "What you ordered" : "Your hire"}</h2>
              <ul className="mt-2 space-y-1 text-sm text-slate-700">
                {view.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
                {view.startAt && view.endAt ? (
                  <li>
                    {formatDateTime(view.startAt)} → {formatDateTime(view.endAt)}
                  </li>
                ) : null}
                {view.fulfilment ? <li className="text-slate-500">{view.fulfilment}</li> : null}
              </ul>
            </div>

            <div className="glass rounded-3xl p-5 sm:p-6">
              <h2 className="text-sm font-bold text-slate-900">Payment</h2>
              <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                {[
                  ["Total", view.totalCents],
                  ["Paid", view.paidCents],
                  ["Balance due", view.balanceCents],
                ].map(([label, cents]) => (
                  <div key={label} className="rounded-2xl bg-white/70 p-2.5 ring-1 ring-white">
                    <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">{label}</p>
                    <p className={`text-base font-black ${label === "Balance due" && Number(cents) > 0 ? "text-amber-600" : "text-slate-900"}`}>{money(Number(cents))}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-[var(--brand)] transition-all" style={{ width: `${pct}%` }} />
              </div>
              {view.proof ? (
                <p className={`mt-3 text-xs font-semibold ${view.proof.status === "rejected" ? "text-rose-600" : view.proof.status === "approved" ? "text-emerald-700" : "text-amber-700"}`}>
                  {PROOF_TEXT[view.proof.status] ?? ""}
                  {view.proof.status === "rejected" && view.proof.reviewNote ? `: ${view.proof.reviewNote}` : view.proof.status === "rejected" ? "." : ""}
                </p>
              ) : null}
              {view.balanceCents > 0 && view.state !== "stopped" ? (
                paying ? (
                  <div className="mt-4">
                    <PaymentProofForm
                      slug={shop.org.slug}
                      kind={view.kind}
                      reference={view.reference}
                      token={view.token}
                      balanceCents={view.balanceCents}
                      money={money}
                      instructions={shop.paymentInstructions}
                      onCancel={() => setPaying(false)}
                      onSent={() => {
                        setPaying(false);
                        void load(view.reference, view.token);
                      }}
                    />
                  </div>
                ) : view.proof?.status === "pending" ? null : (
                  <button type="button" className="brand-btn mt-4 w-full justify-center py-3" onClick={() => setPaying(true)}>
                    Paid by MoMo or bank? Send proof of payment
                  </button>
                )
              ) : null}
            </div>

            {view.state !== "stopped" || view.invoiced ? (
              <div className="glass rounded-3xl p-5 sm:p-6">
                <h2 className="text-sm font-bold text-slate-900">Invoice</h2>
                {view.invoiced ? (
                  <>
                    <p className="mt-1 text-sm text-slate-600">Your invoice is ready. You can open it, print it or save it as a PDF.</p>
                    <a
                      href={`/shop/${shop.org.slug}/track/invoice?ref=${encodeURIComponent(view.reference)}&t=${encodeURIComponent(view.token)}`}
                      className="brand-btn mt-4 w-full justify-center py-3"
                    >
                      View invoice
                    </a>
                  </>
                ) : view.canConfirm ? (
                  <>
                    <p className="mt-1 text-sm text-slate-600">
                      {view.kind === "order" ? "Received everything?" : "Returned the vehicle?"} Confirm to get your invoice.
                    </p>
                    <button type="button" className="brand-btn mt-4 w-full justify-center py-3" disabled={confirming} onClick={() => void confirmReceived()}>
                      {confirming ? <Spinner /> : null}
                      Confirm and get my invoice
                    </button>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-slate-600">
                    {view.kind === "order"
                      ? "Your invoice will appear here once your order is delivered and paid."
                      : "Your invoice will appear here once the vehicle is returned."}
                  </p>
                )}
              </div>
            ) : null}

            <p className="text-center text-xs text-slate-500">
              Questions? Call {shop.org.name}
              {shop.phone ? (
                <>
                  {" "}
                  on <a className="font-semibold text-slate-700 underline" href={`tel:${shop.phone.replace(/\s/g, "")}`}>{shop.phone}</a>
                </>
              ) : null}{" "}
              and give your number {view.reference}. ·{" "}
              <Link href={`/shop/${shop.org.slug}/account`} className="brand-text font-semibold underline">
                Create an account
              </Link>{" "}
              to follow future orders in one place.
            </p>
            {shop.whatsapp ? (
              <a
                href={waLink(shop.whatsapp, `Hello ${shop.org.name}, about my ${view.reference.startsWith("BK") ? "booking" : "order"} ${view.reference}: ${typeof window !== "undefined" ? window.location.href : ""}`)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-3 inline-flex items-center gap-2 rounded-full bg-[#25D366] px-4 py-2 text-sm font-bold text-white"
              >
                Message {shop.org.name} on WhatsApp
              </a>
            ) : null}
          </section>
        ) : (
          <form onSubmit={lookUp} className="glass mt-6 space-y-4 rounded-3xl p-5 sm:p-6">
            <p className="text-sm text-slate-600">
              Use the link in your confirmation email, or enter your order or booking number and the phone number you gave. No account needed.
            </p>
            <Field label="Order or booking number">
              <input
                className={`${inputClass} font-mono uppercase`}
                value={form.reference}
                onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value.toUpperCase() }))}
                placeholder="WEB-… or BK-…"
                autoComplete="off"
                required
              />
            </Field>
            <Field label="Phone number">
              <input type="tel" className={inputClass} value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} placeholder="078…" autoComplete="tel" required />
            </Field>
            <button type="submit" className="brand-btn w-full justify-center py-3" disabled={busy}>
              {busy ? <Spinner /> : null}
              Track it
            </button>
          </form>
        )}
        {error ? <p className="mt-4 rounded-xl bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p> : null}
        <p className="mt-10 text-center text-xs text-slate-400">
          <PoweredBy className="text-slate-500" />
        </p>
      </main>
    </div>
  );
}
