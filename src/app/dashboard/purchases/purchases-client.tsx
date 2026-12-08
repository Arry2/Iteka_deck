"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Purchase, PurchaseItem } from "@/db/schema";
import type { PurchaseRow } from "@/lib/queries";
import { centsToInput, formatDate, formatMoney, formatNumber, statusTone, titleize, toZonedInput, zonedDateFromToday } from "@/lib/format";
import { api } from "@/lib/client";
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
  Spinner,
} from "@/components/ui";
import { useCurrency, useWorkspace } from "@/components/currency";
import { ExportButton } from "@/components/export-button";

type Line = { key: string; productId: number; quantity: number; unitCostCents: number };
type ProductOption = { id: number; name: string; sku: string; costCents: number; unit: string };

const STATUSES = ["received", "ordered", "cancelled"];
const uid = () => Math.random().toString(36).slice(2, 9);

export function PurchasesClient({
  initialPurchases,
  initialItems,
  products,
}: {
  initialPurchases: PurchaseRow[];
  initialItems: Record<string, PurchaseItem[]>;
  products: ProductOption[];
}) {
  const currency = useCurrency();
  const { canManage } = useWorkspace();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PurchaseRow | null>(null);
  const [deleting, setDeleting] = useState<PurchaseRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [supplierName, setSupplierName] = useState("");
  const [status, setStatus] = useState("received");
  const [purchasedAt, setPurchasedAt] = useState(() => toZonedInput(Date.now()).slice(0, 10));
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<Line[]>([
    { key: uid(), productId: products[0]?.id ?? 0, quantity: 20, unitCostCents: products[0]?.costCents ?? 0 },
  ]);

  const list = useApiList<PurchaseRow>({
    initial: initialPurchases,
    endpoint: "/api/purchases",
    itemKey: "purchase",
    optimisticCreate: (payload) =>
      ({
        id: -Date.now(),
        purchasedAt: new Date(),
        createdByName: null,
        itemCount: 0,
        notes: null,
        ...(payload as Partial<PurchaseRow>),
      }) as PurchaseRow,
  });

  const [itemsByPurchase, setItemsByPurchase] = useState<Record<string, PurchaseItem[]>>(initialItems);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.items.filter((purchase) => {
      if (statusFilter !== "all" && purchase.status !== statusFilter) return false;
      if (!q) return true;
      return [purchase.reference, purchase.supplierName, purchase.createdByName]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [list.items, query, statusFilter]);

  const summary = useMemo(() => {
    const spend = filtered
      .filter((p) => p.status !== "cancelled")
      .reduce((sum, p) => sum + p.totalCents, 0);
    const units = filtered.reduce((sum, p) => sum + p.itemCount, 0);
    return { spend, units, open: filtered.filter((p) => p.status === "ordered").length };
  }, [filtered]);

  const total = lines.reduce((sum, l) => sum + l.quantity * l.unitCostCents, 0);

  function startCreate() {
    setEditing(null);
    setSupplierName("");
    setStatus("received");
    setPurchasedAt(toZonedInput(Date.now()).slice(0, 10));
    setNotes("");
    const first = products[0];
    setLines([{ key: uid(), productId: first?.id ?? 0, quantity: 20, unitCostCents: first?.costCents ?? 0 }]);
    setError(null);
    setModalOpen(true);
  }

  function startEdit(purchase: PurchaseRow) {
    const existing = itemsByPurchase[String(purchase.id)] ?? [];
    setEditing(purchase);
    setSupplierName(purchase.supplierName);
    setStatus(purchase.status);
    setPurchasedAt(toZonedInput(purchase.purchasedAt).slice(0, 10));
    setNotes(purchase.notes ?? "");
    setLines(
      existing.length
        ? existing.map((item) => ({
            key: uid(),
            productId: item.productId ?? 0,
            quantity: item.quantity,
            unitCostCents: item.unitCostCents,
          }))
        : [{ key: uid(), productId: products[0]?.id ?? 0, quantity: 20, unitCostCents: products[0]?.costCents ?? 0 }],
    );
    setError(null);
    setModalOpen(true);
  }

  async function save() {
    const valid = lines.filter((l) => l.productId > 0 && l.quantity > 0);
    if (!supplierName.trim()) {
      setError("Supplier name is required.");
      return;
    }
    if (valid.length === 0) {
      setError("Add at least one product line.");
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      supplierName,
      status,
      purchasedAt: new Date(`${purchasedAt}T12:00:00Z`).toISOString(),
      notes: notes || null,
      items: valid.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        unitCostCents: l.unitCostCents,
      })),
    };
    try {
      if (editing) {
        await api(`/api/purchases/${editing.id}`, { method: "PATCH", body: payload });
      } else {
        const response = await api<{ purchase: Purchase }>("/api/purchases", { method: "POST", body: payload });
        setItemsByPurchase((prev) => ({
          ...prev,
          [String(response.purchase.id)]: valid.map((l) => ({
            id: -Math.random(),
            purchaseId: response.purchase.id,
            productId: l.productId,
            productName: products.find((p) => p.id === l.productId)?.name ?? "",
            quantity: l.quantity,
            unitCostCents: l.unitCostCents,
            lineTotalCents: l.quantity * l.unitCostCents,
          })),
        }));
      }
      setModalOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the purchase order.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    const ok = await list.remove(deleting.id);
    if (ok) {
      setDeleting(null);
      router.refresh();
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Supply</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Purchase orders</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {list.items.length} orders · {formatMoney(summary.spend, currency)} spend in view
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton type="purchases" />
          <button type="button" className={btn.accent} onClick={startCreate}>
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M10 4v12M4 10h12" strokeLinecap="round" />
            </svg>
            New purchase
          </button>
        </div>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        {[
          { label: "Spend in view", value: formatMoney(summary.spend, currency) },
          { label: "Units ordered", value: formatNumber(summary.units) },
          { label: "Awaiting delivery", value: String(summary.open) },
        ].map((stat) => (
          <Card key={stat.label}>
            <p className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">{stat.label}</p>
            <p className="mt-2 text-2xl font-black tracking-tight text-slate-900">{stat.value}</p>
          </Card>
        ))}
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-5 py-4">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search reference or supplier…"
            className="min-w-[220px] flex-1"
          />
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {[{ value: "all", label: "All" }, ...STATUSES.map((s) => ({ value: s, label: titleize(s) }))].map(
              (option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setStatusFilter(option.value)}
                  className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                    statusFilter === option.value
                      ? "bg-slate-900 text-white"
                      : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                  }`}
                >
                  {option.label}
                </button>
              ),
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          list.items.length === 0 ? (
            <EmptyState
              icon="🚚"
              title="No purchase orders"
              description="Record stock you buy from suppliers. Received orders post straight into inventory."
              action={
                <button type="button" className={btn.accent} onClick={startCreate}>
                  Raise a purchase order
                </button>
              }
            />
          ) : (
            <EmptyState
              icon="🔍"
              title="No orders match"
              description="Try another supplier or clear the status filter."
              action={
                <button
                  type="button"
                  className={btn.outline}
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                  }}
                >
                  Reset filters
                </button>
              }
            />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[880px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  <th className="px-5 py-3">Reference</th>
                  <th className="px-3 py-3">Supplier</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3 text-right">Units</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((purchase) => (
                  <tr key={purchase.id} className={`transition hover:bg-slate-50/80 ${purchase.id < 0 ? "opacity-60" : ""}`}>
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-bold text-slate-700">{purchase.reference}</p>
                      <p className="text-[11px] text-slate-400">{purchase.createdByName ?? "—"}</p>
                    </td>
                    <td className="px-3 py-3.5 font-semibold text-slate-800">{purchase.supplierName}</td>
                    <td className="px-3 py-3.5 text-xs text-slate-500">{formatDate(purchase.purchasedAt)}</td>
                    <td className="px-3 py-3.5 text-right font-mono text-xs text-slate-600">{purchase.itemCount}</td>
                    <td className="px-3 py-3.5 text-right font-bold text-slate-900">
                      {formatMoney(purchase.totalCents, currency)}
                    </td>
                    <td className="px-3 py-3.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(purchase.status)}`}
                      >
                        {titleize(purchase.status)}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <button type="button" className={btn.tiny} onClick={() => startEdit(purchase)}>
                        Edit
                      </button>
                      {canManage ? (
                        <button
                          type="button"
                          className={btn.tinyDanger}
                          onClick={() => setDeleting(purchase)}
                          disabled={list.isBusy(purchase.id)}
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
        title={editing ? `Edit ${editing.reference}` : "New purchase order"}
        description={
          editing ? "Received quantities are reconciled with stock." : "Marking an order as received adds stock."
        }
        width="max-w-3xl"
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={btn.accent} onClick={() => void save()} disabled={saving}>
              {saving ? <Spinner /> : null}
              {editing ? "Save changes" : "Create order"}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Supplier" className="sm:col-span-2">
              <input
                className={inputClass}
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Shenzhen Apex Electronics"
                autoFocus
              />
            </Field>
            <Field label="Order date">
              <input
                type="date"
                className={inputClass}
                value={purchasedAt}
                max={zonedDateFromToday()}
                onChange={(e) => setPurchasedAt(e.target.value)}
              />
            </Field>
            <Field label="Status" className="sm:col-span-1">
              <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value)}>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {titleize(s)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Notes" className="sm:col-span-2" hint="Optional">
              <input
                className={inputClass}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Bulk reorder for the quarter…"
              />
            </Field>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold tracking-wide text-slate-700 uppercase">Order lines</p>
              <button
                type="button"
                className={btn.tiny}
                onClick={() => {
                  const next = products.find((p) => !lines.some((l) => l.productId === p.id)) ?? products[0];
                  if (next) setLines((prev) => [...prev, { key: uid(), productId: next.id, quantity: 10, unitCostCents: next.costCents }]);
                }}
              >
                + Add line
              </button>
            </div>
            <div className="space-y-2">
              {lines.map((line) => (
                <div
                  key={line.key}
                  className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5"
                >
                  <select
                    className={`${inputClass} col-span-12 py-1.5 text-sm sm:col-span-6`}
                    value={line.productId}
                    onChange={(e) => {
                      const id = Number(e.target.value);
                      const next = products.find((p) => p.id === id);
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, productId: id, unitCostCents: next?.costCents ?? l.unitCostCents }
                            : l,
                        ),
                      );
                    }}
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} · {p.sku}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    className={`${inputClass} col-span-4 py-1.5 text-sm sm:col-span-2`}
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key ? { ...l, quantity: Math.max(1, Number(e.target.value) || 1) } : l,
                        ),
                      )
                    }
                  />
                  <input
                    className={`${inputClass} col-span-6 py-1.5 text-sm sm:col-span-3`}
                    value={(line.unitCostCents / 100).toFixed(2)}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((l) =>
                          l.key === line.key
                            ? { ...l, unitCostCents: Math.max(0, Math.round((Number(e.target.value) || 0) * 100)) }
                            : l,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="col-span-2 text-slate-400 transition hover:text-rose-600 sm:col-span-1"
                    onClick={() => setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== line.key) : prev))}
                    aria-label="Remove line"
                  >
                    <svg viewBox="0 0 20 20" className="mx-auto size-4" fill="none" stroke="currentColor" strokeWidth="2">
                      <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-3">
            <span className="text-sm font-bold text-slate-900">Order total</span>
            <span className="text-lg font-black text-slate-900">{formatMoney(total, currency)}</span>
          </div>

          {error ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete purchase order?"
        message={`${deleting?.reference} will be deleted. Stock it added will be removed from inventory.`}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        busy={deleting ? list.isBusy(deleting.id) : false}
      />
    </div>
  );
}
