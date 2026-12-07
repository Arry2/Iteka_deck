"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatDate, formatMoney, formatNumber, titleize } from "@/lib/format";
import { api } from "@/lib/client";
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

type StockItem = {
  id: number;
  sku: string;
  name: string;
  category: string;
  unit: string;
  stockQty: number;
  reorderLevel: number;
  costCents: number;
  priceCents: number;
  status: string;
};

type AdjustmentRow = {
  id: number;
  reference: string;
  productId: number;
  productName: string | null;
  sku: string | null;
  type: string;
  quantity: number;
  balanceAfter: number;
  reason: string | null;
  createdAt: Date;
  createdByName: string | null;
};

const TYPES = [
  { value: "restock", label: "Restock", direction: 1 },
  { value: "return", label: "Customer return", direction: 1 },
  { value: "recount", label: "Recount correction", direction: -1 },
  { value: "damage", label: "Damage / write-off", direction: -1 },
  { value: "theft", label: "Shrinkage / theft", direction: -1 },
];

export function InventoryClient({
  initialItems,
  initialAdjustments,
  canAdjust,
  planName,
}: {
  initialItems: StockItem[];
  initialAdjustments: AdjustmentRow[];
  canAdjust: boolean;
  planName: string;
}) {
  const currency = useCurrency();
  const { canManage } = useWorkspace();
  const router = useRouter();
  const [tab, setTab] = useState<"levels" | "log">("levels");
  const [query, setQuery] = useState("");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [items, setItems] = useState(initialItems);
  const [adjustments, setAdjustments] = useState(initialAdjustments);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AdjustmentRow | null>(null);

  const [productId, setProductId] = useState(String(initialItems[0]?.id ?? ""));
  const [type, setType] = useState("restock");
  const [quantity, setQuantity] = useState("10");
  const [reason, setReason] = useState("");

  const selectedType = TYPES.find((t) => t.value === type) ?? TYPES[0];
  const selectedProduct = items.find((p) => p.id === Number(productId));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((product) => {
      if (onlyIssues && product.stockQty > product.reorderLevel) return false;
      if (!q) return true;
      return [product.name, product.sku, product.category]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [items, query, onlyIssues]);

  const stats = useMemo(() => {
    const value = items.reduce((sum, p) => sum + p.stockQty * p.costCents, 0);
    const low = items.filter((p) => p.stockQty <= p.reorderLevel).length;
    const out = items.filter((p) => p.stockQty === 0).length;
    const units = items.reduce((sum, p) => sum + p.stockQty, 0);
    return { value, low, out, units };
  }, [items]);

  function openAdjust() {
    setError(null);
    setQuantity("10");
    setReason("");
    setType("restock");
    setModalOpen(true);
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const response = await api<{ adjustment: AdjustmentRow; product: StockItem }>("/api/stock-adjustments", {
        method: "POST",
        body: {
          productId: Number(productId),
          type,
          quantity: Number(quantity) || 0,
          reason: reason || null,
        },
      });
      const direction = selectedType.direction;
      const newAdjustment: AdjustmentRow = {
        ...response.adjustment,
        productName: selectedProduct?.name ?? null,
        sku: selectedProduct?.sku ?? null,
        createdByName: "You",
      };
      setAdjustments((prev) => [newAdjustment, ...prev]);
      setItems((prev) =>
        prev.map((p) => (p.id === response.product.id ? { ...p, stockQty: response.product.stockQty } : p)),
      );
      setModalOpen(false);
      router.refresh();
      void direction;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not record the adjustment.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await api(`/api/stock-adjustments/${deleting.id}`, { method: "DELETE" });
      const reverted = items.find((p) => p.id === deleting.productId);
      if (reverted) {
        setItems((prev) =>
          prev.map((p) => (p.id === reverted.id ? { ...p, stockQty: Math.max(0, p.stockQty - deleting.quantity) } : p)),
        );
      }
      setAdjustments((prev) => prev.filter((a) => a.id !== deleting.id));
      setDeleting(null);
      router.refresh();
    } catch {
      setError("Could not reverse that adjustment.");
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Warehouse</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Stock control</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {items.length} SKUs · {formatNumber(stats.units)} units on hand · {formatMoney(stats.value, currency)} at cost
          </p>
        </div>
        {canAdjust ? (
          <button type="button" className={btn.accent} onClick={openAdjust}>
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M10 4v12M4 10h12" strokeLinecap="round" />
            </svg>
            New adjustment
          </button>
        ) : (
          <Link href="/dashboard/subscription" className={btn.accent}>
            Unlock stock adjustments
          </Link>
        )}
      </header>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Units on hand", value: formatNumber(stats.units) },
          { label: "Stock value", value: formatMoney(stats.value, currency) },
          { label: "Low stock", value: String(stats.low), tone: stats.low ? "text-amber-600" : undefined },
          { label: "Out of stock", value: String(stats.out), tone: stats.out ? "text-rose-600" : undefined },
        ].map((stat) => (
          <Card key={stat.label}>
            <p className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">{stat.label}</p>
            <p className={`mt-2 text-2xl font-black tracking-tight ${stat.tone ?? "text-slate-900"}`}>
              {stat.value}
            </p>
          </Card>
        ))}
      </div>

      {!canAdjust ? (
        <Card className="border-amber-200 bg-amber-50/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-900">Adjustments are read-only on {planName}</p>
              <p className="mt-0.5 text-sm text-amber-800/80">
                You can view stock levels, but recording damage, recounts and restocks requires a paid plan.
              </p>
            </div>
            <Link href="/dashboard/subscription" className={btn.accent}>
              Upgrade plan
            </Link>
          </div>
        </Card>
      ) : null}

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {[
              { value: "levels", label: "Stock levels" },
              { value: "log", label: `Adjustments (${adjustments.length})` },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setTab(option.value as "levels" | "log")}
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
          {tab === "levels" ? (
            <>
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder="Search SKU or product…"
                className="min-w-[200px] flex-1"
              />
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={onlyIssues}
                  onChange={(e) => setOnlyIssues(e.target.checked)}
                  className="size-4 rounded border-slate-300 text-indigo-600"
                />
                Needs attention only
              </label>
            </>
          ) : null}
        </div>

        {tab === "levels" ? (
          filtered.length === 0 ? (
            <EmptyState icon="📦" title="No products match" description="Try a different search term." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                    <th className="px-5 py-3">Product</th>
                    <th className="px-3 py-3">Category</th>
                    <th className="px-3 py-3 text-right">On hand</th>
                    <th className="px-3 py-3 text-right">Reorder at</th>
                    <th className="px-3 py-3">Health</th>
                    <th className="px-5 py-3 text-right">Stock value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((product) => {
                    const ratio = product.reorderLevel > 0 ? product.stockQty / (product.reorderLevel * 3) : 1;
                    return (
                      <tr key={product.id} className="transition hover:bg-slate-50/80">
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-slate-900">{product.name}</p>
                          <p className="font-mono text-[11px] text-slate-400">{product.sku}</p>
                        </td>
                        <td className="px-3 py-3.5">
                          <Badge tone="slate">{product.category}</Badge>
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs font-bold text-slate-800">
                          {product.stockQty} {product.unit}
                        </td>
                        <td className="px-3 py-3.5 text-right font-mono text-xs text-slate-500">
                          {product.reorderLevel}
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100">
                              <div
                                className={`h-full rounded-full ${
                                  product.stockQty === 0
                                    ? "bg-rose-500"
                                    : product.stockQty <= product.reorderLevel
                                      ? "bg-amber-500"
                                      : "bg-emerald-500"
                                }`}
                                style={{ width: `${Math.min(100, Math.max(ratio, 0.06) * 100)}%` }}
                              />
                            </div>
                            <span
                              className={`text-[11px] font-bold ${
                                product.stockQty === 0
                                  ? "text-rose-600"
                                  : product.stockQty <= product.reorderLevel
                                    ? "text-amber-600"
                                    : "text-emerald-600"
                              }`}
                            >
                              {product.stockQty === 0 ? "Out" : product.stockQty <= product.reorderLevel ? "Low" : "OK"}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 text-right font-semibold text-slate-900">
                          {formatMoney(product.stockQty * product.costCents, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : adjustments.length === 0 ? (
          <EmptyState
            icon="🧮"
            title="No stock adjustments"
            description="Damage write-offs, recounts and manual restocks will be logged here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-[11px] font-bold tracking-wider text-slate-500 uppercase">
                  <th className="px-5 py-3">Reference</th>
                  <th className="px-3 py-3">Product</th>
                  <th className="px-3 py-3">Type</th>
                  <th className="px-3 py-3 text-right">Change</th>
                  <th className="px-3 py-3 text-right">Balance</th>
                  <th className="px-3 py-3">Reason</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adjustments.map((adjustment) => (
                  <tr key={adjustment.id} className="transition hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <p className="font-mono text-xs font-bold text-slate-700">{adjustment.reference}</p>
                      <p className="text-[11px] text-slate-400">{formatDate(adjustment.createdAt)}</p>
                    </td>
                    <td className="px-3 py-3.5">
                      <p className="font-semibold text-slate-800">{adjustment.productName ?? "—"}</p>
                      <p className="font-mono text-[11px] text-slate-400">{adjustment.sku}</p>
                    </td>
                    <td className="px-3 py-3.5">
                      <Badge tone={adjustment.quantity > 0 ? "emerald" : "rose"}>{titleize(adjustment.type)}</Badge>
                    </td>
                    <td
                      className={`px-3 py-3.5 text-right font-mono text-xs font-bold ${
                        adjustment.quantity > 0 ? "text-emerald-600" : "text-rose-600"
                      }`}
                    >
                      {adjustment.quantity > 0 ? "+" : ""}
                      {adjustment.quantity}
                    </td>
                    <td className="px-3 py-3.5 text-right font-mono text-xs text-slate-700">
                      {adjustment.balanceAfter}
                    </td>
                    <td className="max-w-[260px] px-3 py-3.5 text-xs text-slate-500">{adjustment.reason ?? "—"}</td>
                    <td className="px-5 py-3.5 text-right">
                      {canAdjust && canManage ? (
                        <button type="button" className={btn.tinyDanger} onClick={() => setDeleting(adjustment)}>
                          Reverse
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Locked</span>
                      )}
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
        title="Stock adjustment"
        description="Record restocks, damage, recounts and shrinkage with a reason."
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={btn.accent} onClick={() => void save()} disabled={saving}>
              {saving ? <Spinner /> : null}
              Record adjustment
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Product">
            <select className={inputClass} value={productId} onChange={(e) => setProductId(e.target.value)}>
              {items.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name} · {product.stockQty} on hand
                </option>
              ))}
            </select>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Adjustment type">
              <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
                {TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Quantity"
              hint={selectedType.direction > 0 ? "adds stock" : "removes stock"}
            >
              <input
                className={inputClass}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                inputMode="numeric"
              />
            </Field>
          </div>
          <Field label="Reason" hint="Optional">
            <input
              className={inputClass}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Cycle count variance corrected"
            />
          </Field>

          {selectedProduct ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-slate-500">Current balance</span>
                <span className="font-mono font-bold text-slate-900">
                  {selectedProduct.stockQty} {selectedProduct.unit}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-slate-500">After adjustment</span>
                <span
                  className={`font-mono font-bold ${
                    selectedType.direction > 0 ? "text-emerald-600" : "text-rose-600"
                  }`}
                >
                  {Math.max(0, selectedProduct.stockQty + selectedType.direction * (Number(quantity) || 0))}{" "}
                  {selectedProduct.unit}
                </span>
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Reverse adjustment?"
        message={`${deleting?.reference} will be removed and the stock change undone.`}
        confirmLabel="Reverse"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
