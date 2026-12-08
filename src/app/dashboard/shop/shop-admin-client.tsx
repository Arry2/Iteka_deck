"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "@/lib/client";
import { formatDate, formatMoney } from "@/lib/format";
import { Badge, btn, Card, EmptyState, Field, inputClass, SearchInput, Spinner, useToast } from "@/components/ui";
import { useCan, useCurrency } from "@/components/currency";
import type { UploadedImage } from "@/components/image-uploader";
import { BrandingCard } from "./branding-card";
import { DiscountsCard, type CodeRow } from "./discounts-card";
import { VehicleArt } from "@/components/vehicle-art";

type ProductItem = { id: number; name: string; sku: string; category: string; priceCents: number; stockQty: number; status: string; shopPublished: boolean };
type VehicleItem = { id: number; name: string; plate: string; type: string; color: string | null; dailyRateCents: number; status: string; shopPublished: boolean };
type Order = { id: number; reference: string; totalCents: number; status: string; soldAt: Date | string; notes: string | null; deliveryAddress: string | null };
type Request = { id: number; reference: string; customerName: string; totalCents: number; status: string; startAt: Date | string; createdAt: Date | string };

function Toggle({ checked, onChange, disabled }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-300 disabled:opacity-50 ${checked ? "bg-gradient-to-r from-indigo-500 to-violet-500 shadow-inner shadow-indigo-900/30" : "bg-slate-300"}`}
    >
      <span
        className={`absolute top-0.5 left-0.5 size-6 rounded-full bg-white shadow-md transition-transform duration-300 [transition-timing-function:cubic-bezier(0.34,1.56,0.64,1)] ${checked ? "translate-x-5" : ""}`}
      />
    </button>
  );
}

export function ShopAdminClient({
  slug,
  companyName,
  allowed,
  initial,
  hasContact,
  products: initialProducts,
  vehicles: initialVehicles,
  orders,
  requests,
  companyProducts,
  canBrand,
  branding,
  codes,
}: {
  companyName: string;
  companyProducts: string[];
  canBrand: boolean;
  branding: { brandColor: string; shopHeadline: string; shopAbout: string; shopPaymentInstructions: string; logo: UploadedImage[] };
  codes: CodeRow[];
  slug: string;
  allowed: boolean;
  initial: { shopEnabled: boolean; rentalsEnabled: boolean; shopTagline: string };
  hasContact: boolean;
  products: ProductItem[];
  vehicles: VehicleItem[];
  orders: Order[];
  requests: Request[];
}) {
  const currency = useCurrency();
  const canManage = useCan("shop.manage");
  const hasShop = companyProducts.includes("shop");
  const hasHire = companyProducts.includes("logistics");
  const title = hasShop ? "Online shop" : "Booking website";
  const toast = useToast();
  const [config, setConfig] = useState(initial);
  const [saving, setSaving] = useState<string | null>(null);
  const [products, setProducts] = useState(initialProducts);
  const [vehicles, setVehicles] = useState(initialVehicles);
  const [query, setQuery] = useState("");
  const [origin] = useState(() => (typeof window === "undefined" ? "" : window.location.origin));
  const url = `${origin}/shop/${slug}`;
  const live = config.shopEnabled || config.rentalsEnabled;

  const visibleProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => !q || [p.name, p.sku, p.category].some((f) => f.toLowerCase().includes(q)));
  }, [products, query]);

  async function saveConfig(changes: Partial<typeof config>, label: string) {
    const previous = config;
    setConfig((c) => ({ ...c, ...changes }));
    setSaving(label);
    try {
      await api("/api/storefront/settings", { method: "PATCH", body: changes });
      toast.push({ title: "Online shop updated", tone: "success" });
    } catch (e) {
      setConfig(previous);
      toast.push({ title: "Couldn't save", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setSaving(null);
    }
  }

  async function publish(kind: "product" | "vehicle", ids: number[], published: boolean) {
    const apply = <T extends { id: number; shopPublished: boolean }>(list: T[]) => list.map((x) => (ids.includes(x.id) ? { ...x, shopPublished: published } : x));
    if (kind === "product") setProducts(apply);
    else setVehicles(apply);
    try {
      await api("/api/storefront/publish", { method: "POST", body: { kind, ids, published } });
    } catch (e) {
      const revert = <T extends { id: number; shopPublished: boolean }>(list: T[]) => list.map((x) => (ids.includes(x.id) ? { ...x, shopPublished: !published } : x));
      if (kind === "product") setProducts(revert);
      else setVehicles(revert);
      toast.push({ title: "Couldn't update", description: e instanceof Error ? e.message : undefined, tone: "error" });
    }
  }

  if (!allowed) {
    return (
      <div className="space-y-6">
        <header>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Sell</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
        </header>
        <Card className="overflow-hidden">
          <div className="pointer-events-none absolute -top-16 -right-16 size-64 rounded-full bg-gradient-to-br from-indigo-400/30 to-violet-400/30 blur-3xl" aria-hidden />
          <div className="max-w-xl space-y-3 py-6">
            <p className="text-4xl">🛍️</p>
            <h2 className="text-xl font-black tracking-tight text-slate-900">Sell your equipment online and take hire requests 24/7</h2>
            <p className="text-sm text-slate-600">
              Your own storefront at <span className="font-mono">/shop/{slug || "your-company"}</span> with a cart, checkout, pay-on-delivery or mobile money,
              and a vehicle hire page with live availability. Orders land straight in Sales and Bookings.
            </p>
            <Link href="/dashboard/subscription" className={btn.accent}>
              Upgrade to Pro to unlock
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const publishedCount = products.filter((p) => p.shopPublished && p.status === "active").length;
  const publishedVehicles = vehicles.filter((v) => v.shopPublished && v.status === "available").length;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Sell</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Your own website{hasShop && hasHire ? " for online sales and vehicle hire" : hasShop ? " for selling online" : " for vehicle bookings"} — with customer accounts, photos and discounts.
          </p>
        </div>
        {live ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={btn.outline}
              onClick={() => {
                void navigator.clipboard?.writeText(url).then(() => toast.push({ title: "Shop link copied", tone: "success" }));
              }}
            >
              Copy link
            </button>
            <a href={`/shop/${slug}`} target="_blank" rel="noopener" className={btn.accent}>
              Open my shop ↗
            </a>
          </div>
        ) : null}
      </header>

      <div className="stagger grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-slate-900">Storefront</h2>
              <p className="mt-1 text-sm text-slate-500">
                {live ? (
                  <>
                    Live at{" "}
                    <a className="font-mono font-semibold text-indigo-600 underline" href={`/shop/${slug}`} target="_blank" rel="noopener">
                      /shop/{slug}
                    </a>
                  </>
                ) : (
                  "Switch on a section below to publish your storefront."
                )}
              </p>
            </div>
            <span className={`flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${live ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
              <span className={`size-2 rounded-full ${live ? "animate-pulse bg-emerald-500" : "bg-slate-400"}`} />
              {live ? "Live" : "Offline"}
            </span>
          </div>
          <div className="mt-5 space-y-3">
            {[
              ...(hasShop ? [{ key: "shopEnabled" as const, title: "Online shop", text: `${publishedCount} product${publishedCount === 1 ? "" : "s"} listed · cart, checkout, pay on delivery or mobile money` }] : []),
              ...(hasHire ? [{ key: "rentalsEnabled" as const, title: "Vehicle hire", text: `${publishedVehicles} vehicle${publishedVehicles === 1 ? "" : "s"} listed · live availability and price, requests go to Bookings` }] : []),
            ].map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-4 rounded-2xl bg-white/60 p-4 ring-1 ring-slate-200/80">
                <div>
                  <p className="font-semibold text-slate-900">{row.title}</p>
                  <p className="text-xs text-slate-500">{row.text}</p>
                </div>
                <div className="flex items-center gap-2">
                  {saving === row.key ? <Spinner className="size-4 text-indigo-500" /> : null}
                  <Toggle checked={config[row.key]} disabled={!canManage || Boolean(saving)} onChange={(v) => saveConfig({ [row.key]: v }, row.key)} />
                </div>
              </div>
            ))}
            <Field label="Tagline" hint="shown under your name">
              <div className="flex gap-2">
                <input
                  className={inputClass}
                  value={config.shopTagline}
                  maxLength={200}
                  disabled={!canManage}
                  onChange={(e) => setConfig((c) => ({ ...c, shopTagline: e.target.value }))}
                  placeholder="Quality equipment, delivered fast."
                />
                <button type="button" className={btn.outline} disabled={!canManage || Boolean(saving)} onClick={() => saveConfig({ shopTagline: config.shopTagline }, "tagline")}>
                  Save
                </button>
              </div>
            </Field>
            {!hasContact ? (
              <p className="rounded-xl bg-amber-50/90 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
                Add your phone number and address in{" "}
                <Link href="/dashboard/settings" className="font-semibold underline">
                  Settings
                </Link>{" "}
                so customers can reach you from the shop.
              </p>
            ) : null}
          </div>
        </Card>

        <Card>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">Latest from the shop</h2>
          <div className="mt-4 space-y-2">
            {[...orders.map((o) => ({ ...o, kind: "order" as const, when: o.soldAt })), ...requests.map((r) => ({ ...r, kind: "booking" as const, when: r.createdAt }))]
              .sort((a, b) => +new Date(b.when) - +new Date(a.when))
              .slice(0, 7)
              .map((item) => (
                <Link
                  key={`${item.kind}${item.id}`}
                  href={item.kind === "order" ? "/dashboard/sales" : "/dashboard/bookings"}
                  className="press flex items-center justify-between gap-3 rounded-xl bg-white/60 px-3 py-2 ring-1 ring-slate-200/70 transition hover:bg-white"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900">
                      {item.kind === "order" ? "🛒" : "🚗"} {item.reference}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {item.kind === "booking" ? `${item.customerName} · ` : ""}
                      {formatDate(item.when)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-slate-900">{formatMoney(item.totalCents, currency)}</p>
                    <Badge tone={item.status === "pending" || item.status === "request" ? "amber" : item.status === "cancelled" || item.status === "refunded" ? "rose" : "emerald"}>
                      {item.status === "request" ? "to confirm" : item.status}
                    </Badge>
                  </div>
                </Link>
              ))}
            {!orders.length && !requests.length ? <p className="py-8 text-center text-sm text-slate-500">No online orders yet — share your shop link.</p> : null}
          </div>
        </Card>
      </div>

      <BrandingCard slug={slug} companyName={companyName} initial={branding} canBrand={canBrand} canEditText={canManage} cta={companyProducts.includes("shop") ? "Shop now" : "Book now"} />

      <DiscountsCard initial={codes} currency={currency} scopes={[...(hasShop ? (["shop"] as const) : []), ...(hasHire ? (["hire"] as const) : [])]} canEdit={canManage} />

      {hasShop ? (
      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/60 p-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">Products in the shop</h2>
            <p className="text-xs text-slate-500">
              {publishedCount} of {products.length} listed. Cost prices and exact stock are never shown to customers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={query} onChange={setQuery} placeholder="Search products…" className="w-56" />
            {canManage ? (
              <>
                <button type="button" className={`${btn.outline} text-xs`} onClick={() => publish("product", visibleProducts.map((p) => p.id), true)}>
                  List all shown
                </button>
                <button type="button" className={`${btn.ghost} text-xs`} onClick={() => publish("product", visibleProducts.map((p) => p.id), false)}>
                  Hide all shown
                </button>
              </>
            ) : null}
          </div>
        </div>
        {products.length === 0 ? (
          <EmptyState icon="📦" title="No products yet" description="Add products first, then choose which ones to sell online." />
        ) : (
          <ul className="rows-enter divide-y divide-slate-100/80">
            {visibleProducts.map((p) => (
              <li key={p.id} className="flex items-center gap-4 px-5 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">{p.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {p.category} · <span className="font-mono">{p.sku}</span> · {p.stockQty} in stock
                    {p.status !== "active" ? " · archived" : ""}
                  </p>
                </div>
                <p className="w-24 text-right text-sm font-bold text-slate-900">{formatMoney(p.priceCents, currency)}</p>
                <Toggle checked={p.shopPublished} disabled={!canManage || p.status !== "active"} onChange={(v) => publish("product", [p.id], v)} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      ) : null}

      {hasHire && vehicles.length ? (
        <Card padded={false}>
          <div className="border-b border-white/60 p-4">
            <h2 className="text-base font-semibold tracking-tight text-slate-900">Vehicles on the hire page</h2>
            <p className="text-xs text-slate-500">Only vehicles that are available (not in maintenance) appear to customers.</p>
          </div>
          <ul className="rows-enter grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
            {vehicles.map((v) => (
              <li key={v.id} className="flex items-center gap-3 rounded-2xl bg-white/60 p-3 ring-1 ring-slate-200/70">
                <VehicleArt type={v.type} color={v.color} className="h-10 w-20 shrink-0" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-900">{v.name}</p>
                  <p className="text-[11px] text-slate-500">
                    {formatMoney(v.dailyRateCents, currency)}/day{v.status !== "available" ? ` · ${v.status}` : ""}
                  </p>
                </div>
                <Toggle checked={v.shopPublished} disabled={!canManage} onChange={(val) => publish("vehicle", [v.id], val)} />
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  );
}
