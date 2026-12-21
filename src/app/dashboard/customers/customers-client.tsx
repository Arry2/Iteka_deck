"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { CustomerRow } from "@/lib/queries";
import { formatDate, formatMoney, initials } from "@/lib/format";
import { useApiList } from "@/components/use-api-list";
import {
  Badge,
  btn,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  inputClass,
  Modal,
  SearchInput,
  SectionHeader,
  Spinner,
} from "@/components/ui";
import { useCurrency, useWorkspace } from "@/components/currency";
import { ExportButton } from "@/components/export-button";

type Draft = {
  name: string;
  email: string;
  phone: string;
  tin: string;
  company: string;
  address: string;
  tier: string;
  notes: string;
  /** "" = no limit. */
  creditLimit: string;
};

const EMPTY: Draft = { name: "", email: "", phone: "", tin: "", company: "", address: "", tier: "regular", notes: "", creditLimit: "" };

const TIERS = [
  { value: "lead", label: "Lead" },
  { value: "regular", label: "Regular" },
  { value: "vip", label: "VIP" },
];

export function CustomersClient({
  initialCustomers,
  customersUsed,
  customersLimit,
  canCreate,
}: {
  initialCustomers: CustomerRow[];
  customersUsed: number;
  customersLimit: number;
  canCreate: boolean;
}) {
  const currency = useCurrency();
  const { canManage } = useWorkspace();
  const [query, setQuery] = useState("");
  const [tierFilter, setTierFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<CustomerRow | null>(null);

  const list = useApiList<CustomerRow>({
    initial: initialCustomers,
    endpoint: "/api/customers",
    itemKey: "customer",
    optimisticCreate: (payload) => ({
      id: -Date.now(),
      createdAt: new Date(),
      orderCount: 0,
      lifetimeValue: 0,
      lastOrderAt: null,
      email: String(payload.email ?? ""),
      phone: String(payload.phone ?? ""),
      company: String(payload.company ?? ""),
      address: String(payload.address ?? ""),
      notes: String(payload.notes ?? ""),
      ...(payload as Partial<CustomerRow>),
    }) as CustomerRow,
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.items.filter((customer) => {
      if (tierFilter !== "all" && customer.tier !== tierFilter) return false;
      if (!q) return true;
      return [customer.name, customer.email, customer.company, customer.phone]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [list.items, query, tierFilter]);

  const totalValue = useMemo(
    () => filtered.reduce((sum, c) => sum + Number(c.lifetimeValue ?? 0), 0),
    [filtered],
  );

  function openCreate() {
    setEditing(null);
    setDraft(EMPTY);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(customer: CustomerRow) {
    setEditing(customer);
    setDraft({
      name: customer.name,
      email: customer.email ?? "",
      phone: customer.phone ?? "",
      tin: customer.tin ?? "",
      company: customer.company ?? "",
      address: customer.address ?? "",
      tier: customer.tier,
      notes: customer.notes ?? "",
      creditLimit: customer.creditLimitCents === null || customer.creditLimitCents === undefined ? "" : String(customer.creditLimitCents / 100),
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function save() {
    if (!draft.name.trim()) {
      setFormError("Customer name is required.");
      return;
    }
    setSaving(true);
    setFormError(null);
    const { creditLimit, ...rest } = draft;
    // Only owners and admins send the credit limit (the server refuses it from staff).
    const payload = { ...rest, email: draft.email.trim() || null, ...(canManage ? { creditLimit } : {}) };
    const result = editing
      ? await list.update(editing.id, payload)
      : await list.create(payload);
    setSaving(false);
    if (result) setModalOpen(false);
  }

  async function confirmDelete() {
    if (!deleting) return;
    const ok = await list.remove(deleting.id);
    if (ok) setDeleting(null);
  }

  const pct = customersLimit > 0 ? Math.min(100, (customersUsed / customersLimit) * 100) : 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Customers</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {list.items.length} contacts · {formatMoney(totalValue, currency)} lifetime value in view
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton type="customers" />
          <Link href="/dashboard/sales?new=1" className={btn.outline}>
            New sale
          </Link>
          <button type="button" className={btn.primary} onClick={openCreate}>
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M10 4v12M4 10h12" strokeLinecap="round" />
            </svg>
            Add customer
          </button>
        </div>
      </header>

      {!canCreate ? (
        <Card className="border-amber-200 bg-amber-50/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-900">Customer limit reached</p>
              <p className="mt-0.5 text-sm text-amber-800/80">
                You&apos;ve used {customersUsed} of {customersLimit} customer slots on your current plan.
              </p>
            </div>
            <Link href="/dashboard/subscription" className={btn.primary}>
              Upgrade plan
            </Link>
          </div>
        </Card>
      ) : (
        <Card className="py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-medium text-slate-500">
              Plan usage: <span className="font-semibold text-slate-800">{customersUsed}</span> of{" "}
              {customersLimit >= 100000 ? "unlimited" : customersLimit} customers
            </p>
            <div className="h-1.5 w-40 overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full ${pct > 85 ? "bg-rose-500" : "bg-indigo-500"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        </Card>
      )}

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search name, email, company…"
            className="min-w-[240px] flex-1"
          />
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {[{ value: "all", label: "All" }, ...TIERS].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setTierFilter(option.value)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                  tierFilter === option.value
                    ? "bg-slate-900 text-white"
                    : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          list.items.length === 0 ? (
            <EmptyState
              icon="👥"
              title="No customers yet"
              description="Add your first contact to start tracking deals, notes and lifetime value."
              action={
                <button type="button" className={btn.primary} onClick={openCreate}>
                  Add your first customer
                </button>
              }
            />
          ) : (
            <EmptyState
              icon="🔍"
              title="No matches"
              description="Try a different search term or clear the tier filter."
              action={
                <button
                  type="button"
                  className={btn.outline}
                  onClick={() => {
                    setQuery("");
                    setTierFilter("all");
                  }}
                >
                  Clear filters
                </button>
              }
            />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-3 py-3">Contact</th>
                  <th className="px-3 py-3">Tier</th>
                  <th className="px-3 py-3 text-right">Orders</th>
                  <th className="px-3 py-3 text-right">Lifetime value</th>
                  <th className="px-3 py-3">Last order</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((customer) => (
                  <tr
                    key={customer.id}
                    className={`transition hover:bg-slate-50/80 ${customer.id < 0 ? "opacity-60" : ""}`}
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <span
                          className={`flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ${
                            customer.tier === "vip"
                              ? "bg-amber-400"
                              : customer.tier === "lead"
                                ? "bg-slate-400"
                                : "bg-indigo-500"
                          }`}
                        >
                          {customer.id < 0 ? <Spinner className="size-3.5" /> : initials(customer.name)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">{customer.name}</p>
                          <p className="truncate text-xs text-slate-400">
                            {customer.company || "Individual"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <p className="truncate text-xs text-slate-600">{customer.email || "—"}</p>
                      <p className="truncate text-xs text-slate-400">{customer.phone || "—"}</p>
                    </td>
                    <td className="px-3 py-3.5">
                      <Badge
                        tone={customer.tier === "vip" ? "amber" : customer.tier === "lead" ? "slate" : "indigo"}
                      >
                        {customer.tier === "vip" ? "VIP" : customer.tier.charAt(0).toUpperCase() + customer.tier.slice(1)}
                      </Badge>
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-xs text-slate-600">
                      {customer.orderCount}
                    </td>
                    <td className="px-3 py-3.5 text-right font-semibold text-slate-900">
                      {formatMoney(Number(customer.lifetimeValue), currency)}
                      {Number(customer.owedCents ?? 0) > 0 ? (
                        <span className={`block text-[11px] font-medium ${customer.creditLimitCents !== null && customer.creditLimitCents !== undefined && Number(customer.owedCents) > customer.creditLimitCents ? "text-rose-700" : "text-amber-700"}`}>
                          owes {formatMoney(Number(customer.owedCents), currency)}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3.5 text-xs text-slate-500">
                      {customer.lastOrderAt ? formatDate(customer.lastOrderAt) : "Never"}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <button type="button" className={btn.tiny} onClick={() => openEdit(customer)}>
                        Edit
                      </button>
                      {canManage ? (
                        <button
                          type="button"
                          className={btn.tinyDanger}
                          onClick={() => setDeleting(customer)}
                          disabled={list.isBusy(customer.id)}
                        >
                          Delete
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit customer" : "Add customer"}
        description={editing ? `Updating ${editing.name}` : "Create a contact you can bill and track."}
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={btn.primary} onClick={() => void save()} disabled={saving}>
              {saving ? <Spinner /> : null}
              {editing ? "Save changes" : "Add customer"}
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" className="sm:col-span-2">
            <input
              className={inputClass}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Amara Osei"
              autoFocus
            />
          </Field>
          <Field label="Email">
            <input
              className={inputClass}
              value={draft.email}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })}
              placeholder="amara@company.com"
            />
          </Field>
          <Field label="Phone">
            <input
              className={inputClass}
              value={draft.phone}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
              placeholder="+250 788 123 456"
            />
          </Field>
          {canManage ? (
            <Field label="Credit limit (ideni)" hint="empty = no limit · 0 = no credit">
              <input
                className={`${inputClass} tabular-nums`}
                inputMode="decimal"
                value={draft.creditLimit}
                onChange={(e) => setDraft({ ...draft, creditLimit: e.target.value.replace(/[^\d.,]/g, "") })}
                placeholder="No limit"
              />
            </Field>
          ) : null}
          <Field label="TIN" hint="Optional · goes on their tax receipts">
            <input
              className={inputClass}
              value={draft.tin}
              onChange={(e) => setDraft({ ...draft, tin: e.target.value.replace(/[^\d\s-]/g, "").slice(0, 11) })}
              inputMode="numeric"
              placeholder="9 digits"
            />
          </Field>
          <Field label="Company">
            <input
              className={inputClass}
              value={draft.company}
              onChange={(e) => setDraft({ ...draft, company: e.target.value })}
              placeholder="Brightloop Studio"
            />
          </Field>
          <Field label="Tier">
            <select
              className={inputClass}
              value={draft.tier}
              onChange={(e) => setDraft({ ...draft, tier: e.target.value })}
            >
              {TIERS.map((tier) => (
                <option key={tier.value} value={tier.value}>
                  {tier.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Address" className="sm:col-span-2">
            <input
              className={inputClass}
              value={draft.address}
              onChange={(e) => setDraft({ ...draft, address: e.target.value })}
              placeholder="410 Harrison St, San Francisco"
            />
          </Field>
          <Field label="Notes" className="sm:col-span-2" hint="Optional">
            <textarea
              className={`${inputClass} min-h-[84px] resize-y`}
              value={draft.notes}
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
              placeholder="Payment terms, delivery preferences, history…"
            />
          </Field>
        </div>
        {formError ? (
          <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
            {formError}
          </p>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete customer?"
        message={`${deleting?.name} will be removed. Any sales linked to them stay in your history but become unassigned.`}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        busy={deleting ? list.isBusy(deleting.id) : false}
      />
    </div>
  );
}
