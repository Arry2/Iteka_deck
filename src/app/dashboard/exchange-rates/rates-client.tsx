"use client";

import { useMemo, useState } from "react";
import { Badge, btn, Card, EmptyState, Field, inputClass, SectionHeader, Spinner, useToast } from "@/components/ui";
import { CURRENCIES } from "@/lib/format";

type Rate = { currency: string; rate: string; source: string; updatedAt: string };

const fmt = (n: number, d = 4) => n.toLocaleString("en-US", { maximumFractionDigits: d });
/** Rates keep 6 significant digits, so 1 RWF in USD shows as 0.000689655, not 0.0007. */
const fmtRate = (n: number) => (n >= 1000 ? fmt(n, 2) : n.toLocaleString("en-US", { maximumSignificantDigits: 6 }));

/** Exchange rates: today's rates, a converter, and the company's own rates. */
export function RatesClient({ base, initial, canEdit }: { base: string; initial: Rate[]; canEdit: boolean }) {
  const toast = useToast();
  const [rates, setRates] = useState(initial);
  const [busy, setBusy] = useState<string | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState("");
  const [amount, setAmount] = useState("100");
  const [from, setFrom] = useState(initial[0]?.currency ?? base);
  const [to, setTo] = useState(base);

  async function act(body: Record<string, unknown>, key: string, done?: string) {
    setBusy(key);
    try {
      const res = await fetch("/api/exchange-rates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't save.");
      setRates(data.rates);
      if (done) toast.push({ title: done, tone: "success" });
      return true;
    } catch (e) {
      toast.push({ title: e instanceof Error ? e.message : "Couldn't save.", tone: "error" });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const value = (c: string) => (c === base ? 1 : Number(rates.find((r) => r.currency === c)?.rate ?? NaN));
  const converted = useMemo(() => {
    const n = Number(amount.replace(/[\s,]/g, ""));
    const a = value(from);
    const b = value(to);
    return Number.isFinite(n) && a && b ? (n * a) / b : NaN;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, from, to, rates]);
  const choices = [base, ...rates.map((r) => r.currency)];
  const missing = CURRENCIES.filter((c) => c !== base && !rates.some((r) => r.currency === c));

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Exchange rates"
        description={`How much one unit of each currency is worth in ${base}. Used when a customer pays in another currency and for prices on your website.`}
        action={
          canEdit ? (
            <button type="button" className={btn.primary} disabled={busy !== null} onClick={() => act({ action: "refresh" }, "refresh", "Rates updated")}>
              {busy === "refresh" ? <Spinner /> : null} Update market rates
            </button>
          ) : undefined
        }
      />

      <Card>
        <h2 className="text-base font-semibold text-slate-900">Converter</h2>
        <div className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_auto_auto_auto]">
          <Field label="Amount">
            <input className={inputClass} value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
          </Field>
          <Field label="From">
            <select className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)}>
              {choices.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
          <button type="button" className={`${btn.ghost} mb-0.5`} onClick={() => { setFrom(to); setTo(from); }} aria-label="Swap currencies">⇄</button>
          <Field label="To">
            <select className={inputClass} value={to} onChange={(e) => setTo(e.target.value)}>
              {choices.map((c) => <option key={c}>{c}</option>)}
            </select>
          </Field>
        </div>
        <p className="mt-4 text-2xl font-semibold tracking-tight text-slate-900" aria-live="polite">
          {Number.isFinite(converted) ? `${fmt(converted, 2)} ${to}` : "Add a rate to convert"}
        </p>
      </Card>

      <Card>
        {rates.length === 0 ? (
          <EmptyState title="No rates yet" description={canEdit ? "Update market rates to get today's rates for USD, EUR, GBP, KES, UGX and TZS, or add a currency below." : "Ask an owner or admin to add rates."} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-slate-500">
                <tr>
                  <th className="py-2 pr-3 font-medium">Currency</th>
                  <th className="py-2 pr-3 font-medium">1 unit in {base}</th>
                  <th className="py-2 pr-3 font-medium">1 {base} in it</th>
                  <th className="py-2 pr-3 font-medium">Source</th>
                  {canEdit ? <th className="py-2 font-medium"><span className="sr-only">Actions</span></th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rates.map((r) => {
                  const draft = edit[r.currency];
                  return (
                    <tr key={r.currency}>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900">{r.currency}</td>
                      <td className="py-2.5 pr-3">
                        {draft !== undefined ? (
                          <input className={`${inputClass} w-36`} value={draft} autoFocus inputMode="decimal" aria-label={`Rate for ${r.currency}`} onChange={(e) => setEdit({ ...edit, [r.currency]: e.target.value })} />
                        ) : (
                          fmtRate(Number(r.rate))
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">{fmtRate(1 / Number(r.rate))}</td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={r.source === "manual" ? "amber" : "slate"}>{r.source === "manual" ? "Typed in" : "Market"}</Badge>
                        <span className="ml-2 text-xs text-slate-500">{new Date(r.updatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                      </td>
                      {canEdit ? (
                        <td className="py-2.5 text-right whitespace-nowrap">
                          {draft !== undefined ? (
                            <>
                              <button type="button" className={btn.primary} disabled={busy !== null} onClick={async () => { if (await act({ action: "set", currency: r.currency, rate: draft }, r.currency, `${r.currency} rate saved`)) { const n = { ...edit }; delete n[r.currency]; setEdit(n); } }}>Save</button>
                              <button type="button" className={btn.ghost} onClick={() => { const n = { ...edit }; delete n[r.currency]; setEdit(n); }}>Cancel</button>
                            </>
                          ) : (
                            <>
                              <button type="button" className={btn.ghost} onClick={() => setEdit({ ...edit, [r.currency]: r.rate })}>Type a rate</button>
                              {r.source === "manual" ? (
                                <button type="button" className={btn.ghost} disabled={busy !== null} onClick={() => act({ action: "market", currency: r.currency }, r.currency, `${r.currency} uses the market rate`)}>Use market rate</button>
                              ) : null}
                              <button type="button" className={btn.ghost} disabled={busy !== null} onClick={() => act({ action: "remove", currency: r.currency }, r.currency, `${r.currency} removed`)}>Remove</button>
                            </>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {canEdit ? (
          <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-4">
            <Field label="Add a currency">
              <select className={inputClass} value={adding} onChange={(e) => setAdding(e.target.value)}>
                <option value="">Choose…</option>
                {missing.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <button type="button" className={btn.outline} disabled={!adding || busy !== null} onClick={async () => { if (await act({ action: "market", currency: adding }, "add", `${adding} added`)) setAdding(""); }}>
              Add with market rate
            </button>
          </div>
        ) : null}
        <p className="mt-4 text-xs text-slate-500">Market rates come from open.er-api.com and update every day. A rate you type in (for example the BNR or your bank&apos;s rate) is kept until you switch back.</p>
      </Card>
    </div>
  );
}
