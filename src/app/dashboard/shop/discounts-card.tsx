"use client";

import { useState } from "react";
import { api } from "@/lib/client";
import { formatDate, formatMoney, zonedDateFromToday } from "@/lib/format";
import { Badge, btn, Card, Field, inputClass, Modal, Spinner, useToast } from "@/components/ui";

export type CodeRow = {
  id: number;
  code: string;
  kind: string;
  value: number;
  appliesTo: string;
  minOrderCents: number;
  maxUses: number | null;
  usedCount: number;
  endsAt: Date | string | null;
  active: boolean;
};

const EMPTY = { code: "", kind: "percent", value: "10", appliesTo: "all", minOrder: "", maxUses: "", endsAt: "" };

/** Discount codes customers can type at checkout or when requesting a vehicle. */
export function DiscountsCard({ initial, currency, scopes, canEdit }: { initial: CodeRow[]; currency: string; scopes: ("shop" | "hire")[]; canEdit: boolean }) {
  const toast = useToast();
  const [codes, setCodes] = useState(initial);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ ...EMPTY, appliesTo: scopes.length === 1 ? scopes[0] : "all" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setSaving(true);
    setError(null);
    try {
      const { code } = await api<{ code: CodeRow }>("/api/storefront/discounts", { method: "POST", body: form });
      setCodes((list) => [code, ...list]);
      setOpen(false);
      toast.push({ title: `Code ${code.code} created`, tone: "success" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't create the code.");
    } finally {
      setSaving(false);
    }
  }
  async function toggle(row: CodeRow) {
    try {
      const { code } = await api<{ code: CodeRow }>(`/api/storefront/discounts/${row.id}`, { method: "PATCH", body: { active: !row.active } });
      setCodes((list) => list.map((c) => (c.id === row.id ? code : c)));
    } catch (e) {
      toast.push({ title: "Couldn't update", description: e instanceof Error ? e.message : undefined, tone: "error" });
    }
  }
  async function remove(row: CodeRow) {
    try {
      await api(`/api/storefront/discounts/${row.id}`, { method: "DELETE" });
      setCodes((list) => list.filter((c) => c.id !== row.id));
    } catch (e) {
      toast.push({ title: "Couldn't delete", description: e instanceof Error ? e.message : undefined, tone: "error" });
    }
  }

  const label = (c: CodeRow) => (c.kind === "percent" ? `${c.value}% off` : `${formatMoney(c.value, currency)} off`);
  const expired = (c: CodeRow) => Boolean(c.endsAt && new Date(c.endsAt) <= new Date());
  const usedUp = (c: CodeRow) => c.maxUses !== null && c.usedCount >= c.maxUses;

  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/60 p-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">Discount codes</h2>
          <p className="text-xs text-slate-500">Customers type them at checkout or when requesting a vehicle. Sale prices are set on each product or vehicle.</p>
        </div>
        {canEdit ? (
          <button type="button" className={btn.primary} onClick={() => setOpen(true)}>
            New code
          </button>
        ) : null}
      </div>
      {codes.length === 0 ? (
        <p className="p-8 text-center text-sm text-slate-500">No codes yet — try WELCOME10 for 10% off a first order.</p>
      ) : (
        <ul className="rows-enter divide-y divide-slate-100/80">
          {codes.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-3 px-5 py-3">
              <span className="rounded-lg bg-slate-900 px-2.5 py-1 tabular-nums text-xs font-semibold tracking-wider text-white">{c.code}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">
                  {label(c)} <span className="font-normal text-slate-500">· {c.appliesTo === "all" ? "shop & hire" : c.appliesTo === "shop" ? "shop orders" : "vehicle hire"}</span>
                </p>
                <p className="text-[11px] text-slate-500">
                  Used {c.usedCount}
                  {c.maxUses ? ` / ${c.maxUses}` : ""}
                  {c.minOrderCents ? ` · min ${formatMoney(c.minOrderCents, currency)}` : ""}
                  {c.endsAt ? ` · until ${formatDate(c.endsAt)}` : ""}
                </p>
              </div>
              <Badge tone={!c.active ? "slate" : expired(c) || usedUp(c) ? "amber" : "emerald"}>
                {!c.active ? "Off" : expired(c) ? "Expired" : usedUp(c) ? "Used up" : "Active"}
              </Badge>
              {canEdit ? (
                <>
                  <button type="button" className={btn.tiny} onClick={() => toggle(c)}>
                    {c.active ? "Turn off" : "Turn on"}
                  </button>
                  <button type="button" className={btn.tinyDanger} onClick={() => remove(c)}>
                    Delete
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="New discount code"
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="button" className={btn.primary} onClick={create} disabled={saving}>
              {saving ? <Spinner /> : null}
              Create code
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Code">
            <input className={`${inputClass} tabular-nums`} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="WELCOME10" />
          </Field>
          <Field label="Applies to">
            <select className={inputClass} value={form.appliesTo} onChange={(e) => setForm((f) => ({ ...f, appliesTo: e.target.value }))}>
              {scopes.length > 1 ? <option value="all">Shop & hire</option> : null}
              {scopes.includes("shop") ? <option value="shop">Shop orders</option> : null}
              {scopes.includes("hire") ? <option value="hire">Vehicle hire</option> : null}
            </select>
          </Field>
          <Field label="Type">
            <select className={inputClass} value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
              <option value="percent">Percentage off</option>
              <option value="fixed">Amount off</option>
            </select>
          </Field>
          <Field label={form.kind === "percent" ? "Percent (1–90)" : `Amount (${currency})`}>
            <input className={inputClass} inputMode="decimal" value={form.value} onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))} />
          </Field>
          <Field label="Minimum order" hint="optional">
            <input className={inputClass} inputMode="decimal" value={form.minOrder} onChange={(e) => setForm((f) => ({ ...f, minOrder: e.target.value }))} />
          </Field>
          <Field label="Max uses" hint="optional">
            <input className={inputClass} inputMode="numeric" value={form.maxUses} onChange={(e) => setForm((f) => ({ ...f, maxUses: e.target.value }))} />
          </Field>
          <Field label="Ends" hint="optional" className="sm:col-span-2">
            <input type="date" className={inputClass} min={zonedDateFromToday()} value={form.endsAt} onChange={(e) => setForm((f) => ({ ...f, endsAt: e.target.value }))} />
          </Field>
        </div>
        {error ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p> : null}
      </Modal>
    </Card>
  );
}
