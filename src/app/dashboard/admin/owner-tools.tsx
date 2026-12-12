"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { centsToInput, formatDate, formatMoney, toZonedInput, zonedDateFromToday } from "@/lib/format";
import { btn, inputClass } from "@/components/styles";
import { Card, Field, Modal, SectionHeader, Spinner, useToast } from "@/components/ui";

export type PlatformSettings = {
  support: { phone: string; email: string };
  prices: Record<"free" | "pro" | "business", { monthlyCents: number; yearlyCents: number }>;
};

/** Plan prices and the support contact shown everywhere. Platform owner only. */
export function PricesCard({ initial }: { initial: PlatformSettings }) {
  const toast = useToast();
  const [saved, setSaved] = useState(initial);
  const [form, setForm] = useState({
    supportPhone: initial.support.phone,
    supportEmail: initial.support.email,
    proMonthly: centsToInput(initial.prices.pro.monthlyCents),
    proYearly: centsToInput(initial.prices.pro.yearlyCents),
    businessMonthly: centsToInput(initial.prices.business.monthlyCents),
    businessYearly: centsToInput(initial.prices.business.yearlyCents),
  });
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save() {
    setBusy(true);
    try {
      const result = await api<PlatformSettings>("/api/admin/settings", {
        method: "PATCH",
        body: {
          supportPhone: form.supportPhone,
          supportEmail: form.supportEmail,
          prices: { pro: { monthly: form.proMonthly, yearly: form.proYearly }, business: { monthly: form.businessMonthly, yearly: form.businessYearly } },
        },
      });
      setSaved(result);
      toast.push({ title: "Saved", description: "New prices apply to the next payment. The support contact shows everywhere within a minute.", tone: "success" });
    } catch (error) {
      toast.push({ title: "Couldn't save", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const money = (label: string, key: keyof typeof form, was: number) => (
    <Field label={label} hint={`now ${formatMoney(was)}`}>
      <div className="relative">
        <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-400">$</span>
        <input className={`${inputClass} pl-7`} inputMode="decimal" value={form[key]} onChange={set(key)} />
      </div>
    </Field>
  );

  return (
    <Card>
      <SectionHeader
        title="Plan prices & support contact"
        description="Only you can change these. Prices apply to every new payment; companies already paid keep their period. Starter is always free."
      />
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {money("Pro · monthly", "proMonthly", saved.prices.pro.monthlyCents)}
        {money("Pro · yearly", "proYearly", saved.prices.pro.yearlyCents)}
        {money("Business · monthly", "businessMonthly", saved.prices.business.monthlyCents)}
        {money("Business · yearly", "businessYearly", saved.prices.business.yearlyCents)}
      </div>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Itekadeck support phone">
          <input className={inputClass} type="tel" value={form.supportPhone} onChange={set("supportPhone")} />
        </Field>
        <Field label="Itekadeck support email">
          <input className={inputClass} type="email" value={form.supportEmail} onChange={set("supportEmail")} />
        </Field>
      </div>
      <div className="mt-5 flex justify-end">
        <button type="button" className={btn.primary} onClick={() => void save()} disabled={busy}>
          {busy ? <Spinner /> : null}
          Save prices & contact
        </button>
      </div>
    </Card>
  );
}

type OrgLite = { id: number; name: string; plan: string; giftEndsAt: Date | string | null; discountPercent: number; discountEndsAt: Date | string | null; discountNote: string | null };

/** Gift Pro/Business for some months to a company on Starter. */
export function GiftDialog({ org, onClose, onDone }: { org: OrgLite; onClose: () => void; onDone: (plan: string, endsAt: string) => void }) {
  const toast = useToast();
  const [plan, setPlan] = useState<"pro" | "business">("pro");
  const [months, setMonths] = useState(3);
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    try {
      const r = await api<{ plan: string; giftEndsAt: string }>("/api/admin/platform", { method: "PATCH", body: { organizationId: org.id, action: "gift", plan, months } });
      toast.push({ title: `${org.name} has ${plan === "pro" ? "Pro" : "Business"} until ${formatDate(r.giftEndsAt)}`, description: "Their owner and admins were notified.", tone: "success" });
      onDone(r.plan, r.giftEndsAt);
    } catch (error) {
      toast.push({ title: "Couldn't send the gift", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Gift a plan to ${org.name}`}
      description={org.giftEndsAt ? `They already have a gift until ${formatDate(org.giftEndsAt)} — this adds to it.` : "Free for the months you choose, then back to Starter automatically."}
      footer={
        <>
          <button type="button" className={btn.ghost} onClick={onClose}>Cancel</button>
          <button type="button" className={btn.primary} onClick={() => void send()} disabled={busy}>
            {busy ? <Spinner /> : null} Send gift
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan">
          <select className={inputClass} value={plan} onChange={(e) => setPlan(e.target.value === "business" ? "business" : "pro")}>
            <option value="pro">Pro</option>
            <option value="business">Business</option>
          </select>
        </Field>
        <Field label="For how long">
          <select className={inputClass} value={months} onChange={(e) => setMonths(Number(e.target.value))}>
            {[1, 2, 3, 6, 12, 24].map((m) => (
              <option key={m} value={m}>{m} month{m === 1 ? "" : "s"}</option>
            ))}
          </select>
        </Field>
      </div>
    </Modal>
  );
}

/** Percentage off a company's plan, optionally until a date. */
export function DiscountDialog({ org, onClose, onDone }: { org: OrgLite; onClose: () => void; onDone: (percent: number, endsAt: string | null, note: string | null) => void }) {
  const toast = useToast();
  const [percent, setPercent] = useState(String(org.discountPercent || 20));
  const [endsAt, setEndsAt] = useState(org.discountEndsAt ? toZonedInput(org.discountEndsAt).slice(0, 10) : "");
  const [note, setNote] = useState(org.discountNote ?? "");
  const [busy, setBusy] = useState(false);
  async function save(value: number) {
    setBusy(true);
    try {
      const r = await api<{ discountPercent: number; discountEndsAt: string | null }>("/api/admin/platform", {
        method: "PATCH",
        body: { organizationId: org.id, action: "discount", percent: value, endsAt: endsAt || null, note: note || null },
      });
      toast.push({ title: value ? `${org.name}: ${value}% off` : `Discount removed for ${org.name}`, tone: "success" });
      onDone(r.discountPercent, r.discountEndsAt, value ? note || null : null);
    } catch (error) {
      toast.push({ title: "Couldn't save the discount", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Discount for ${org.name}`}
      description="Taken off every paid plan when they pay. They see the discount on their Plan & billing page."
      footer={
        <>
          {org.discountPercent ? (
            <button type="button" className={btn.danger} onClick={() => void save(0)} disabled={busy}>Remove discount</button>
          ) : null}
          <button type="button" className={btn.ghost} onClick={onClose}>Cancel</button>
          <button type="button" className={btn.primary} onClick={() => void save(Number(percent))} disabled={busy}>
            {busy ? <Spinner /> : null}
            Save discount
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Percent off" hint="1–90">
          <input className={inputClass} inputMode="numeric" value={percent} onChange={(e) => setPercent(e.target.value.replace(/\D/g, "").slice(0, 2))} />
        </Field>
        <Field label="Until" hint="optional">
          <input className={inputClass} type="date" min={zonedDateFromToday()} value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </Field>
        <Field label="Note for the company" hint="optional" className="sm:col-span-2">
          <input className={inputClass} value={note} maxLength={160} onChange={(e) => setNote(e.target.value)} placeholder="Thanks for being one of our first customers!" />
        </Field>
      </div>
    </Modal>
  );
}

/** Deleting a company: the name must be typed exactly. */
export function DeleteOrgDialog({ org, onClose, onDone }: { org: { id: number; name: string }; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  async function remove() {
    setBusy(true);
    try {
      await api("/api/admin/platform", { method: "PATCH", body: { organizationId: org.id, action: "delete", confirmName: name } });
      toast.push({ title: `${org.name} deleted`, tone: "success" });
      onDone();
    } catch (error) {
      toast.push({ title: "Couldn't delete", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Delete ${org.name}?`}
      description="Deletes the company and everything in it — products, sales, vehicles, bookings, invoices, website customers. This can't be undone. Download a Backup first if you might need it."
      footer={
        <>
          <button type="button" className={btn.ghost} onClick={onClose}>Cancel</button>
          <button type="button" className={btn.dangerSolid} onClick={() => void remove()} disabled={busy || name !== org.name}>
            {busy ? <Spinner /> : null}
            Delete company
          </button>
        </>
      }
    >
      <Field label={`Type "${org.name}" to confirm`}>
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      </Field>
    </Modal>
  );
}

type Preview = { user: { name: string; email: string }; companiesDeleted: string[]; companiesHandedOver: Array<{ name: string; newOwner: string }> };

/** Deleting an account: shows exactly what happens to their companies first. */
export function DeleteUserDialog({ person, onClose, onDone }: { person: { id: number; name: string; email: string }; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    api<{ preview: Preview }>("/api/admin/users", { method: "DELETE", body: { userId: person.id } })
      .then((r) => alive && setPreview(r.preview))
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Couldn't check this account."));
    return () => {
      alive = false;
    };
  }, [person.id]);
  async function remove() {
    setBusy(true);
    try {
      await api("/api/admin/users", { method: "DELETE", body: { userId: person.id, confirm: true } });
      toast.push({ title: `${person.name}'s account deleted`, tone: "success" });
      onDone();
    } catch (e) {
      toast.push({ title: "Couldn't delete", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={`Delete ${person.name}'s account?`}
      description={`${person.email} — they're signed out everywhere and can't sign in again. This can't be undone.`}
      footer={
        <>
          <button type="button" className={btn.ghost} onClick={onClose}>Cancel</button>
          <button type="button" className={btn.dangerSolid} onClick={() => void remove()} disabled={busy || !preview}>
            {busy ? <Spinner /> : null}
            Delete account
          </button>
        </>
      }
    >
      {error ? (
        <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{error}</p>
      ) : !preview ? (
        <div className="flex justify-center py-6"><Spinner className="size-5" /></div>
      ) : (
        <div className="space-y-3 text-sm text-slate-700">
          {preview.companiesDeleted.length ? (
            <p className="rounded-lg bg-rose-50 p-3 text-rose-800">
              <strong>Also deleted</strong> (they&apos;re its only member): {preview.companiesDeleted.join(", ")} — with all of its data.
            </p>
          ) : null}
          {preview.companiesHandedOver.length ? (
            <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
              <strong>Handed over:</strong> {preview.companiesHandedOver.map((c) => `${c.name} → ${c.newOwner} becomes owner`).join("; ")}.
            </p>
          ) : null}
          {!preview.companiesDeleted.length && !preview.companiesHandedOver.length ? <p>Their companies keep running; only this account is removed.</p> : null}
          <p className="text-xs text-slate-500">Sales and bookings they recorded stay in each company&apos;s history.</p>
        </div>
      )}
    </Modal>
  );
}
