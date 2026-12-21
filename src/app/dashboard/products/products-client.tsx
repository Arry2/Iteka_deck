"use client";

import { useMemo, useState } from "react";
import { ImageUploader, type UploadedImage } from "@/components/image-uploader";
import Link from "next/link";
import type { Product } from "@/db/schema";
import { centsToInput, formatMoney, toZonedInput, zonedDateFromToday } from "@/lib/format";
import { useApiList } from "@/components/use-api-list";
import { AiWriteButton } from "@/components/ai-writer";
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
import { ScanBox } from "@/components/scan-box";

type Draft = {
  sku: string;
  barcode: string;
  name: string;
  category: string;
  unit: string;
  cost: string;
  price: string;
  stockQty: string;
  reorderLevel: string;
  description: string;
  status: string;
  shopPublished: boolean;
  salePrice: string;
  saleEndsAt: string;
  taxType: string;
};

const EMPTY: Draft = {
  sku: "",
  barcode: "",
  name: "",
  category: "",
  unit: "pcs",
  cost: "0.00",
  price: "0.00",
  stockQty: "0",
  reorderLevel: "5",
  description: "",
  status: "active",
  shopPublished: false,
  salePrice: "",
  saleEndsAt: "",
  taxType: "B",
};

const CATEGORIES = [
  "Audio",
  "Computing",
  "Accessories",
  "Home",
  "Office",
  "Photography",
  "Wearables",
  "Outdoor",
  "General",
];

/** New and edited products can be saved with no internet and synced later. */
const PRODUCT_OFFLINE = {
  kind: "product" as const,
  label: (payload: Record<string, unknown>, editing: boolean) => `${editing ? "Edit product" : "New product"}: ${String(payload.name ?? "")}`.slice(0, 120),
};

export function ProductsClient({
  initialProducts,
  initialPhotos = {},
  productsUsed,
  productsLimit,
  canCreate,
}: {
  initialProducts: Product[];
  initialPhotos?: Record<number, UploadedImage[]>;
  productsUsed: number;
  productsLimit: number;
  canCreate: boolean;
}) {
  const currency = useCurrency();
  const { canManage } = useWorkspace();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [stockFilter, setStockFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [photos, setPhotos] = useState<Record<number, UploadedImage[]>>(initialPhotos);
  const [deleting, setDeleting] = useState<Product | null>(null);

  const list = useApiList<Product>({
    initial: initialProducts,
    endpoint: "/api/products",
    itemKey: "product",
    optimisticCreate: (payload) =>
      ({
        id: -Date.now(),
        createdAt: new Date(),
        unitsSold: 0,
        description: null,
        ...(payload as Partial<Product>),
      }) as Product,
    offline: PRODUCT_OFFLINE,
  });

  const categories = useMemo(
    () => [...new Set(list.items.map((p) => p.category))].sort(),
    [list.items],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.items.filter((product) => {
      if (category !== "all" && product.category !== category) return false;
      if (stockFilter === "low" && product.stockQty > product.reorderLevel) return false;
      if (stockFilter === "out" && product.stockQty > 0) return false;
      if (!q) return true;
      return [product.name, product.sku, product.category]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [list.items, query, category, stockFilter]);

  const stats = useMemo(() => {
    const stockValue = list.items.reduce((sum, p) => sum + p.stockQty * p.costCents, 0);
    const retailValue = list.items.reduce((sum, p) => sum + p.stockQty * p.priceCents, 0);
    const low = list.items.filter((p) => p.stockQty <= p.reorderLevel).length;
    return { stockValue, retailValue, low };
  }, [list.items]);

  function openCreate() {
    setEditing(null);
    const suggestedSku = `SKU-${Math.floor(1000 + Math.random() * 8999)}`;
    setDraft({ ...EMPTY, sku: suggestedSku });
    setError(null);
    setModalOpen(true);
  }

  function openEdit(product: Product) {
    setEditing(product);
    setDraft({
      sku: product.sku,
      barcode: (product as { barcode?: string | null }).barcode ?? "",
      name: product.name,
      category: product.category,
      unit: product.unit,
      cost: centsToInput(product.costCents),
      price: centsToInput(product.priceCents),
      stockQty: String(product.stockQty),
      reorderLevel: String(product.reorderLevel),
      description: product.description ?? "",
      status: product.status,
      shopPublished: Boolean(product.shopPublished),
      salePrice: product.salePriceCents ? centsToInput(product.salePriceCents) : "",
      saleEndsAt: product.saleEndsAt ? toZonedInput(product.saleEndsAt).slice(0, 10) : "",
      taxType: (product as { taxType?: string | null }).taxType ?? "B",
    });
    setError(null);
    setModalOpen(true);
  }

  async function save() {
    if (!draft.name.trim() || !draft.sku.trim()) {
      setError("SKU and product name are required.");
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      ...draft,
      cost: draft.cost,
      price: draft.price,
      stockQty: Number(draft.stockQty) || 0,
      reorderLevel: Number(draft.reorderLevel) || 0,
      description: draft.description || null,
      category: draft.category || "General",
    };
    const result = editing ? await list.update(editing.id, payload) : await list.create(payload);
    setSaving(false);
    if (!result) return;
    if (!editing && result.id > 0) {
      // Keep the form open so photos can be added straight away.
      setEditing(result);
      return;
    }
    setModalOpen(false);
  }

  async function confirmDelete() {
    if (!deleting) return;
    const ok = await list.remove(deleting.id);
    if (ok) setDeleting(null);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Products</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {list.items.length} SKUs · {formatMoney(stats.stockValue, currency)} at cost · {formatMoney(stats.retailValue, currency)} at retail
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton type="products" />
          <Link href="/dashboard/inventory" className={btn.outline}>
            Stock control
          </Link>
          <button type="button" className={btn.primary} onClick={openCreate}>
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M10 4v12M4 10h12" strokeLinecap="round" />
            </svg>
            Add product
          </button>
        </div>
      </header>

      <div className="stat-strip grid gap-4 sm:grid-cols-3">
        {[
          { label: "SKUs tracked", value: String(list.items.length), tone: "text-slate-900" },
          { label: "Stock value at cost", value: formatMoney(stats.stockValue, currency), tone: "text-slate-900" },
          { label: "Low / out of stock", value: String(stats.low), tone: stats.low > 0 ? "text-amber-600" : "text-slate-900" },
        ].map((stat) => (
          <Card key={stat.label}>
            <p className="text-xs font-medium text-slate-400">{stat.label}</p>
            <p className={`mt-2 text-2xl font-semibold tracking-tight ${stat.tone}`}>{stat.value}</p>
          </Card>
        ))}
      </div>

      {!canCreate ? (
        <Card className="border-amber-200 bg-amber-50/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-amber-900">Catalogue limit reached</p>
              <p className="mt-0.5 text-sm text-amber-800/80">
                {productsUsed} of {productsLimit} product slots used on your plan.
              </p>
            </div>
            <Link href="/dashboard/subscription" className={btn.primary}>
              Upgrade plan
            </Link>
          </div>
        </Card>
      ) : null}

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-5 py-4">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search name or SKU…"
            className="min-w-[220px] flex-1"
          />
          <select
            className={`${inputClass} w-auto min-w-[140px]`}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="all">All categories</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1">
            {[
              { value: "all", label: "All" },
              { value: "low", label: "Low" },
              { value: "out", label: "Out" },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setStockFilter(option.value)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                  stockFilter === option.value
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
              icon="📦"
              title="No products yet"
              description="Add your first SKU with cost, price and reorder level to start selling."
              action={
                <button type="button" className={btn.primary} onClick={openCreate}>
                  Add your first product
                </button>
              }
            />
          ) : (
            <EmptyState
              icon="🔍"
              title="Nothing matches those filters"
              description="Try another search term or reset the category and stock filters."
              action={
                <button
                  type="button"
                  className={btn.outline}
                  onClick={() => {
                    setQuery("");
                    setCategory("all");
                    setStockFilter("all");
                  }}
                >
                  Reset filters
                </button>
              }
            />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Product</th>
                  <th className="px-3 py-3">Category</th>
                  <th className="px-3 py-3 text-right">Cost</th>
                  <th className="px-3 py-3 text-right">Price</th>
                  <th className="px-3 py-3 text-right">Margin</th>
                  <th className="px-3 py-3 text-right">Stock</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((product) => {
                  const margin =
                    product.priceCents > 0
                      ? ((product.priceCents - product.costCents) / product.priceCents) * 100
                      : 0;
                  const low = product.stockQty <= product.reorderLevel;
                  return (
                    <tr key={product.id} className={`transition hover:bg-slate-50/80 ${product.id < 0 ? "opacity-60" : ""}`}>
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">
                            {product.id < 0 ? (
                              <Spinner className="size-3.5" />
                            ) : photos[product.id]?.[0] ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={photos[product.id][0].url} alt="" className="size-full object-cover" loading="lazy" />
                            ) : (
                              product.category.slice(0, 2).toUpperCase()
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900">{product.name}</p>
                            <p className="truncate tabular-nums text-[11px] text-slate-400">{product.sku}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-3.5">
                        <Badge tone="slate">{product.category}</Badge>
                      </td>
                      <td className="px-3 py-3.5 text-right text-slate-600">{formatMoney(product.costCents, currency)}</td>
                      <td className="px-3 py-3.5 text-right font-semibold text-slate-900">
                        {formatMoney(product.priceCents, currency)}
                        {product.salePriceCents && (!product.saleEndsAt || new Date(product.saleEndsAt) > new Date()) ? (
                          <span className="block text-[11px] font-semibold text-rose-600">Online {formatMoney(product.salePriceCents, currency)}</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-3.5 text-right">
                        <span
                          className={`font-semibold ${margin < 25 ? "text-amber-600" : "text-emerald-600"}`}
                        >
                          {margin.toFixed(0)}%
                        </span>
                      </td>
                      <td className="px-3 py-3.5 text-right">
                        {product.status === "archived" ? (
                          <Badge tone="slate">Archived</Badge>
                        ) : (
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold ${
                              product.stockQty === 0
                                ? "bg-rose-50 text-rose-600"
                                : low
                                  ? "bg-amber-50 text-amber-700"
                                  : "bg-emerald-50 text-emerald-700"
                            }`}
                          >
                            {product.stockQty} {product.unit}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <button type="button" className={btn.tiny} onClick={() => openEdit(product)}>
                          Edit
                        </button>
                        {canManage ? (
                          <button
                            type="button"
                            className={btn.tinyDanger}
                            onClick={() => setDeleting(product)}
                            disabled={list.isBusy(product.id)}
                          >
                            Delete
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? "Edit product" : "Add product"}
        description={editing ? `${editing.sku} — ${editing.name}` : "Create a new SKU in your catalogue."}
        width="max-w-2xl"
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={btn.primary} onClick={() => void save()} disabled={saving}>
              {saving ? <Spinner /> : null}
              {editing ? "Save changes" : "Add product"}
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Product name" className="sm:col-span-2">
            <input
              className={inputClass}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              placeholder="Aurora Studio Headphones"
              autoFocus
            />
          </Field>
          <Field label="SKU" hint="Unique">
            <input
              className={`${inputClass} tabular-nums`}
              value={draft.sku}
              onChange={(e) => setDraft({ ...draft, sku: e.target.value.toUpperCase() })}
              placeholder="AUD-HP-700"
            />
          </Field>
          <Field label="Barcode" hint={draft.barcode ? `✓ ${draft.barcode}` : "Optional · scan it"}>
            <ScanBox
              compact
              placeholder={draft.barcode || "Scan the product's barcode"}
              onCode={(code) => setDraft((d) => ({ ...d, barcode: code }))}
            />
            {draft.barcode ? (
              <button type="button" className="mt-1 text-xs font-medium text-rose-700 hover:underline" onClick={() => setDraft((d) => ({ ...d, barcode: "" }))}>
                Remove barcode
              </button>
            ) : null}
          </Field>
          <Field label="Category">
            <input
              className={inputClass}
              list="category-options"
              value={draft.category}
              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
              placeholder="Audio"
            />
            <datalist id="category-options">
              {CATEGORIES.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Cost price">
            <input
              className={inputClass}
              value={draft.cost}
              onChange={(e) => setDraft({ ...draft, cost: e.target.value })}
              inputMode="numeric"
            />
          </Field>
          <Field label="Selling price">
            <input
              className={inputClass}
              value={draft.price}
              onChange={(e) => setDraft({ ...draft, price: e.target.value })}
              inputMode="numeric"
            />
          </Field>
          <Field label="Stock on hand">
            <input
              className={inputClass}
              value={draft.stockQty}
              onChange={(e) => setDraft({ ...draft, stockQty: e.target.value })}
              inputMode="numeric"
            />
          </Field>
          <Field label="Reorder level">
            <input
              className={inputClass}
              value={draft.reorderLevel}
              onChange={(e) => setDraft({ ...draft, reorderLevel: e.target.value })}
              inputMode="numeric"
            />
          </Field>
          <Field label="Unit">
            <select
              className={inputClass}
              value={draft.unit}
              onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
            >
              {["pcs", "box", "kg", "litre", "set", "pair", "g"].map((unit) => (
                <option key={unit} value={unit}>
                  {unit === "g" ? "g (weighed · price per gram)" : unit}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tax band" hint="For tax receipts">
            <select className={inputClass} value={draft.taxType} onChange={(e) => setDraft({ ...draft, taxType: e.target.value })}>
              <option value="B">B · Standard VAT</option>
              <option value="A">A · Exempt</option>
              <option value="C">C · Zero-rated (exports)</option>
              <option value="D">D · Not subject to VAT</option>
            </select>
          </Field>
          <Field label="Status">
            <select
              className={inputClass}
              value={draft.status}
              onChange={(e) => setDraft({ ...draft, status: e.target.value })}
            >
              <option value="active">Active</option>
              <option value="archived">Archived</option>
            </select>
          </Field>
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-xs font-semibold text-slate-700">Photos</p>
            {editing && editing.id > 0 ? (
              <ImageUploader
                key={editing.id}
                ownerType="product"
                ownerId={editing.id}
                initial={photos[editing.id] ?? []}
                onChange={(images) => setPhotos((all) => ({ ...all, [editing.id]: images }))}
              />
            ) : (
              <p className="rounded-xl border-2 border-dashed border-slate-200 p-3 text-xs text-slate-500">Save the product first — then add up to 6 photos.</p>
            )}
          </div>
          <Field label="Online sale price" hint="optional — shows the regular price struck through">
            <input className={inputClass} inputMode="decimal" value={draft.salePrice} onChange={(e) => setDraft({ ...draft, salePrice: e.target.value })} placeholder="e.g. 89.00" />
          </Field>
          <Field label="Sale ends" hint="optional">
            <input type="date" className={inputClass} min={zonedDateFromToday()} value={draft.saleEndsAt} onChange={(e) => setDraft({ ...draft, saleEndsAt: e.target.value })} />
          </Field>
          <label className="flex items-center gap-3 rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-200 sm:col-span-2">
            <input
              type="checkbox"
              className="size-4 accent-indigo-600"
              checked={draft.shopPublished}
              onChange={(e) => setDraft({ ...draft, shopPublished: e.target.checked })}
            />
            <span>
              <span className="font-semibold text-slate-900">Show in my online shop</span>
              <span className="block text-xs text-slate-500">Customers see the name, price, description and whether it&apos;s in stock — never your cost price.</span>
            </span>
          </label>
          <Field label="Description" className="sm:col-span-2" hint="Optional">
            <textarea
              className={`${inputClass} min-h-[76px] resize-y`}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              placeholder="Specs, packaging, supplier notes…"
            />
            <AiWriteButton
              kind="product"
              id={editing?.id}
              context={() => ({ name: draft.name, details: [draft.category, draft.unit ? `sold per ${draft.unit}` : "", draft.description].filter(Boolean).join(", ") })}
              onText={(text) => setDraft((d) => ({ ...d, description: text }))}
            />
          </Field>
        </div>
        {error ? (
          <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
            {error}
          </p>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete product?"
        message={`${deleting?.name} will be removed from the catalogue. Historical sales lines keep the product name.`}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        busy={deleting ? list.isBusy(deleting.id) : false}
      />
    </div>
  );
}
