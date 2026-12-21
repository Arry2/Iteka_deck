"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { centsToInput, formatDate, formatDateTime, formatMoney, statusTone, toZonedInput, zonedDateFromToday } from "@/lib/format";
import { fillUssd, rwfFor, ussdHref } from "@/lib/ussd";
import { btn, inputClass } from "@/components/styles";
import { Card, Field, Modal, SectionHeader, Spinner, useToast } from "@/components/ui";

export type PlatformSettings = {
  support: { phone: string; email: string };
  prices: Record<"free" | "pro" | "business", { monthlyCents: number; yearlyCents: number }>;
  momo: { enabled: boolean; payCode: string | null; phone: string | null; name: string | null; usdRate: number; payUssd: string; phoneUssd: string };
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

/** Where companies send plan money by USSD: your MoMo Pay code and/or number. */
export function MomoUssdCard({ initial }: { initial: PlatformSettings }) {
  const toast = useToast();
  const [form, setForm] = useState({
    payCode: initial.momo.payCode ?? "",
    phone: initial.momo.phone ?? "",
    name: initial.momo.name ?? "",
    usdRate: String(initial.momo.usdRate),
    payUssd: initial.momo.payUssd,
    phoneUssd: initial.momo.phoneUssd,
  });
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const sample = rwfFor(initial.prices.pro.monthlyCents, Number(form.usdRate) || initial.momo.usdRate);

  async function save() {
    setBusy(true);
    try {
      await api("/api/admin/settings", { method: "PATCH", body: { momo: form } });
      toast.push({ title: "Saved", description: form.payCode || form.phone ? "Companies can now pay plans by MoMo code." : "Paying by MoMo code is switched off.", tone: "success" });
    } catch (error) {
      toast.push({ title: "Couldn't save", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const preview = [
    form.payCode ? fillUssd(form.payUssd, { code: form.payCode, amount: sample }) : null,
    form.phone ? fillUssd(form.phoneUssd, { phone: form.phone, amount: sample }) : null,
  ].filter(Boolean) as string[];

  return (
    <Card>
      <SectionHeader
        title="Pay by MoMo code (*182#)"
        description="Companies dial your MoMo Pay code or send to your MoMo number, then type the transaction ID. Each payment waits in Plan payments until you approve it. Leave both empty to turn this off."
      />
      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="MoMo Pay code" hint="merchant code">
          <input className={`${inputClass} tabular-nums`} inputMode="numeric" placeholder="123456" value={form.payCode} onChange={set("payCode")} />
        </Field>
        <Field label="MoMo number" hint="optional">
          <input className={`${inputClass} tabular-nums`} type="tel" placeholder="0788 123 456" value={form.phone} onChange={set("phone")} />
        </Field>
        <Field label="Name on the MoMo account" hint="shown to payers">
          <input className={inputClass} placeholder="Itekadeck Ltd" value={form.name} onChange={set("name")} />
        </Field>
        <Field label="RWF for 1 USD" hint="amount to send">
          <input className={`${inputClass} tabular-nums`} inputMode="numeric" value={form.usdRate} onChange={set("usdRate")} />
        </Field>
      </div>
      <details className="mt-4 rounded-lg border border-slate-200 px-3 py-2">
        <summary className="cursor-pointer text-sm font-medium text-slate-700">Dial codes</summary>
        <p className="mt-2 text-xs text-slate-500">
          {"{code}"}, {"{phone}"} and {"{amount}"} are filled in. Check them on your own phone before you save.
        </p>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Field label="To pay a MoMo Pay code">
            <input className={`${inputClass} font-mono`} value={form.payUssd} onChange={set("payUssd")} />
          </Field>
          <Field label="To send to a MoMo number">
            <input className={`${inputClass} font-mono`} value={form.phoneUssd} onChange={set("phoneUssd")} />
          </Field>
        </div>
      </details>
      {preview.length ? (
        <p className="mt-4 text-sm text-slate-600">
          Payers see:{" "}
          {preview.map((code) => (
            <a key={code} href={ussdHref(code)} className="mr-3 font-mono font-semibold text-indigo-700">
              {code}
            </a>
          ))}
          <span className="text-slate-400">and Pro monthly as {sample.toLocaleString("en-US")} RWF</span>
        </p>
      ) : null}
      <div className="mt-5 flex justify-end">
        <button type="button" className={btn.primary} onClick={() => void save()} disabled={busy}>
          {busy ? <Spinner /> : null}
          Save MoMo details
        </button>
      </div>
    </Card>
  );
}

type PlanPaymentRow = {
  id: number;
  reference: string;
  orgName: string | null;
  userName: string | null;
  userEmail: string | null;
  plan: string;
  billingCycle: string;
  amountCents: number;
  localAmount: string | null;
  status: string;
  method: string;
  payerPhone: string | null;
  transactionId: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
};

const PAYMENT_STATUS: Array<{ id: string; label: string }> = [
  { id: "all", label: "All" },
  { id: "waiting", label: "Waiting" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
  { id: "refunded", label: "Refunded" },
];

function statusLabel(status: string) {
  if (status === "pending_review" || status === "pending") return "Waiting";
  if (status === "succeeded") return "Approved";
  if (status === "failed") return "Rejected";
  return status.charAt(0).toUpperCase() + status.slice(1);
}

/** Every plan payment: filter by dates and status, approve / reject / refund MoMo code payments. */
export function PlanPaymentsCard() {
  const toast = useToast();
  const [filters, setFilters] = useState({ status: "waiting", method: "all", from: "", to: "", q: "", sort: "newest" });
  const [loaded, setLoaded] = useState<{ key: string; data: { payments: PlanPaymentRow[]; waitingCount: number; approvedCents: number } } | null>(null);
  const [acting, setActing] = useState<number | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== "" && v !== "all"));
    const key = `${params}#${reload}`;
    let gone = false;
    api<{ payments: PlanPaymentRow[]; waitingCount: number; approvedCents: number }>(`/api/admin/plan-payments?${params}`)
      .then((result) => {
        if (!gone) setLoaded({ key, data: result });
      })
      .catch((error: unknown) => {
        if (!gone) toast.push({ title: "Couldn't load payments", description: error instanceof Error ? error.message : undefined, tone: "error" });
      });
    return () => {
      gone = true;
    };
  }, [filters, reload, toast]);

  async function review(row: PlanPaymentRow, action: "approve" | "reject" | "refund") {
    let note: string | null = null;
    if (action === "reject") {
      note = window.prompt("Why are you rejecting it? The company sees this.", "No MoMo payment with this transaction ID");
      if (!note) return;
    } else if (action === "refund") {
      if (!window.confirm(`Send ${row.localAmount ?? formatMoney(row.amountCents)} back to ${row.payerPhone ?? "the payer"} on MoMo first. Then mark it refunded? ${row.orgName ?? "The company"} goes back to Starter.`)) return;
    }
    setActing(row.id);
    try {
      await api("/api/admin/plan-payments", { method: "PATCH", body: { id: row.id, action, note } });
      toast.push({ title: action === "approve" ? `Approved: ${row.orgName ?? ""} is on ${row.plan}` : action === "reject" ? "Rejected" : "Marked refunded", tone: "success" });
      setReload((n) => n + 1);
    } catch (error) {
      toast.push({ title: "Couldn't update", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setActing(null);
    }
  }

  const data = loaded?.data ?? null;
  const loading = !loaded;
  const setF = (key: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilters((f) => ({ ...f, [key]: e.target.value }));

  return (
    <Card>
      <SectionHeader
        title={`Plan payments${data?.waitingCount ? ` · ${data.waitingCount} waiting` : ""}`}
        description="Check each MoMo code payment against your MoMo messages, then approve it to switch the plan on."
      />
      <div className="mt-4 flex flex-wrap gap-1.5" role="tablist" aria-label="Status">
        {PAYMENT_STATUS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={filters.status === s.id}
            onClick={() => setFilters((f) => ({ ...f, status: s.id }))}
            className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset transition ${filters.status === s.id ? "bg-indigo-600 text-white ring-indigo-600" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
          >
            {s.label}
            {s.id === "waiting" && data?.waitingCount ? ` (${data.waitingCount})` : ""}
          </button>
        ))}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="From">
          <input type="date" className={inputClass} value={filters.from} onChange={setF("from")} />
        </Field>
        <Field label="To">
          <input type="date" className={inputClass} value={filters.to} onChange={setF("to")} />
        </Field>
        <Field label="Paid by">
          <select className={inputClass} value={filters.method} onChange={setF("method")}>
            <option value="all">Any way</option>
            <option value="momo_ussd">MoMo code</option>
            <option value="mtn_momo">MoMo prompt</option>
            <option value="card">Card</option>
          </select>
        </Field>
        <Field label="Sort">
          <select className={inputClass} value={filters.sort} onChange={setF("sort")}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="amount">Biggest amount</option>
          </select>
        </Field>
        <Field label="Search">
          <input className={inputClass} placeholder="Company, ID, phone…" value={filters.q} onChange={setF("q")} />
        </Field>
      </div>

      <div className="mt-4 overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead>
            <tr className="bg-slate-50 text-xs font-medium text-slate-500">
              <th className="px-3 py-2.5">Date</th>
              <th className="px-3 py-2.5">Company</th>
              <th className="px-3 py-2.5">Plan</th>
              <th className="px-3 py-2.5">Paid by</th>
              <th className="px-3 py-2.5 text-right">Amount</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5 text-right">Review</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && !data ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                  <Spinner />
                </td>
              </tr>
            ) : data && data.payments.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-sm text-slate-500">
                  No payments match. Try another status or dates.
                </td>
              </tr>
            ) : (
              data?.payments.map((row) => (
                <tr key={row.id} className="align-top">
                  <td className="px-3 py-3 text-xs whitespace-nowrap text-slate-500">{formatDateTime(row.createdAt)}</td>
                  <td className="px-3 py-3">
                    <p className="font-medium text-slate-900">{row.orgName ?? "—"}</p>
                    <p className="text-xs text-slate-500">{row.userName ?? ""}</p>
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-600">
                    {row.plan} · {row.billingCycle}
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-600">
                    {row.method === "momo_ussd" ? "MoMo code" : row.method === "mtn_momo" ? "MoMo prompt" : "Card"}
                    {row.payerPhone ? <span className="block tabular-nums">{row.payerPhone}</span> : null}
                    {row.method === "momo_ussd" && row.transactionId ? <span className="block font-mono text-slate-900">ID {row.transactionId}</span> : null}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    <span className="font-semibold text-slate-900">{row.localAmount ?? formatMoney(row.amountCents)}</span>
                    {row.localAmount ? <span className="block text-xs text-slate-400">{formatMoney(row.amountCents)}</span> : null}
                  </td>
                  <td className="px-3 py-3">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(row.status)}`}>{statusLabel(row.status)}</span>
                    {row.reviewNote ? <span className="mt-1 block max-w-[180px] text-xs text-slate-500">{row.reviewNote}</span> : null}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap">
                    {row.method === "momo_ussd" && row.status === "pending_review" ? (
                      <span className="inline-flex gap-1.5">
                        <button type="button" className={btn.primary} disabled={acting === row.id} onClick={() => void review(row, "approve")}>
                          Approve
                        </button>
                        <button type="button" className={btn.outline} disabled={acting === row.id} onClick={() => void review(row, "reject")}>
                          Reject
                        </button>
                      </span>
                    ) : row.method === "momo_ussd" && row.status === "succeeded" ? (
                      <button type="button" className={btn.outline} disabled={acting === row.id} onClick={() => void review(row, "refund")}>
                        Refund
                      </button>
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {data ? (
        <p className="mt-3 text-xs text-slate-500">
          {data.payments.length} shown · approved in this list: <span className="font-semibold text-slate-700">{formatMoney(data.approvedCents)}</span>
        </p>
      ) : null}
    </Card>
  );
}
