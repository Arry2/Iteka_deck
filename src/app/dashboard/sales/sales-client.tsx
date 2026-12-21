"use client";

import { RecordPaymentModal } from "@/components/record-payment";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SaleItem, Sale } from "@/db/schema";
import type { SaleRow } from "@/lib/queries";
import { CustomerTrust } from "@/components/customer-trust";
import { centsToInput, formatDate, formatMoney, monthLabel, statusTone, titleize } from "@/lib/format";
import { api, ApiClientError, OfflineQueuedError } from "@/lib/client";
import { ScanBox } from "@/components/scan-box";
import { matchScan } from "@/lib/devices/barcode";
import { loadDevices, readScale, sendToPrinter } from "@/lib/devices/connect";
import { EscPos, receiptBytes } from "@/lib/devices/escpos";
import { printOfflineReceipt, type OfflineReceipt } from "@/components/offline-receipt";
import { useApiList } from "@/components/use-api-list";
import { RevenueChart } from "@/components/charts";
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

type Line = { key: string; productId: number; quantity: number; unitPriceCents: number };

type CustomerOption = { id: number; name: string; tier: string; tin?: string | null };
type ProductOption = { id: number; name: string; sku: string; barcode?: string | null; priceCents: number; stockQty: number; unit: string; taxType?: string };

const STATUSES = ["paid", "pending", "refunded"];
const METHODS = [
  { value: "cash", label: "Cash" },
  { value: "mobile_money", label: "Mobile money (MoMo)" },
  { value: "card", label: "Card" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "wallet", label: "Wallet" },
];

const uid = () => Math.random().toString(36).slice(2, 9);

export function SalesClient({
  initialSales,
  initialItems,
  customers,
  products,
  series,
  taxRateBp,
  openNew,
  canUseReports,
  monthlyLimit,
  rates = [],
  ebmMode = "off",
  company = null,
}: {
  initialSales: SaleRow[];
  initialItems: Record<string, SaleItem[]>;
  customers: CustomerOption[];
  products: ProductOption[];
  series: Array<{ key: string; revenueCents: number; costCents: number; orders: number }>;
  taxRateBp: number;
  openNew: boolean;
  canUseReports: boolean;
  monthlyLimit: number;
  /** Exchange rates (1 foreign = rate company currency) for "Paid in". */
  rates?: Array<{ currency: string; rate: string }>;
  /** Tax receipts (EBM): off | training | live. The buyer TIN box shows when they're on. */
  ebmMode?: string;
  /** Printed on direct (ESC/POS) receipts. */
  company?: { address: string | null; phone: string | null; tin: string | null; invoiceNote: string | null } | null;
}) {
  const currency = useCurrency();
  const { canManage, orgName } = useWorkspace();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState("all");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SaleRow | null>(null);
  const [deleting, setDeleting] = useState<SaleRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** The sale just recorded, offered for printing. */
  const [justSaved, setJustSaved] = useState<{ docId: string; reference: string } | null>(null);
  const [offlineSaved, setOfflineSaved] = useState<OfflineReceipt | null>(null);

  // form state
  const [customerId, setCustomerId] = useState<string>("");
  const [status, setStatus] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");
  /** Fields left unchosen when "Record sale" was pressed; outlined in red. */
  const [missing, setMissing] = useState<string[]>([]);
  const [discount, setDiscount] = useState("0.00");
  const [notes, setNotes] = useState("");
  const [paidIn, setPaidIn] = useState("");
  const [buyerTin, setBuyerTin] = useState("");
  /** Card approval code or MoMo transaction ID, to match against the machine / MoMo later. */
  const [paymentRef, setPaymentRef] = useState("");
  const [fxReceived, setFxReceived] = useState("");
  const [lines, setLines] = useState<Line[]>([{ key: uid(), productId: 0, quantity: 1, unitPriceCents: 0 }]);

  const [payingFor, setPayingFor] = useState<SaleRow | null>(null);
  const list = useApiList<SaleRow>({
    initial: initialSales,
    endpoint: "/api/sales",
    itemKey: "sale",
  });

  const [itemsBySale, setItemsBySale] = useState<Record<string, SaleItem[]>>(initialItems);

  useEffect(() => {
    if (openNew) {
      startCreate();
      router.replace("/dashboard/sales");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openNew]);

  const months = useMemo(() => {
    const set = new Set(list.items.map((s) => `${s.soldAt.toISOString().slice(0, 7)}`));
    return [...set].sort().reverse();
  }, [list.items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.items.filter((sale) => {
      if (statusFilter !== "all" && sale.status !== statusFilter) return false;
      if (monthFilter !== "all" && sale.soldAt.toISOString().slice(0, 7) !== monthFilter) return false;
      if (!q) return true;
      return [sale.reference, sale.customerName, sale.soldByName]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(q));
    });
  }, [list.items, query, statusFilter, monthFilter]);

  const summary = useMemo(() => {
    const revenue = filtered.reduce((sum, s) => (s.status === "refunded" ? sum : sum + s.totalCents), 0);
    const cost = filtered.reduce((sum, s) => (s.status === "refunded" ? sum : sum + s.costCents), 0);
    const outstanding = filtered
      .filter((s) => s.status === "pending")
      .reduce((sum, s) => sum + Math.max(0, s.totalCents - s.paidCents), 0);
    return { revenue, cost, profit: revenue - cost, outstanding, count: filtered.length };
  }, [filtered]);

  const totals = useMemo(() => {
    const subtotal = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceCents, 0);
    const discountCents = Math.min(Math.round((Number.parseFloat(discount) || 0) * 100), subtotal);
    // Same rule as the server: only standard-rated (band B) items carry the tax.
    const taxable = lines.reduce((sum, l) => {
      const band = products.find((p) => p.id === l.productId)?.taxType ?? "B";
      return sum + (band === "B" ? l.quantity * l.unitPriceCents : 0);
    }, 0);
    const taxableAfter = subtotal > 0 ? taxable - (discountCents * taxable) / subtotal : 0;
    const taxCents = Math.round((taxableAfter * taxRateBp) / 10000);
    return { subtotal, discountCents, taxCents, total: subtotal - discountCents + taxCents };
  }, [lines, discount, taxRateBp, products]);
  const fxRate = paidIn ? Number(rates.find((r) => r.currency === paidIn)?.rate ?? 0) : 0;
  const fxReceivedCents = Math.round((Number.parseFloat(fxReceived.replace(/[\s,]/g, "")) || 0) * 100);
  const fxInBase = fxRate ? Math.round(fxReceivedCents * fxRate) : 0;

  function startCreate() {
    setEditing(null);
    // Nothing is pre-chosen: every sale is recorded on purpose.
    setCustomerId("");
    setStatus("");
    setPaymentMethod("");
    setMissing([]);
    setDiscount("0.00");
    setNotes("");
    setPaidIn("");
    setFxReceived("");
    setBuyerTin("");
    setLines([{ key: uid(), productId: 0, quantity: 1, unitPriceCents: 0 }]);
    setError(null);
    setModalOpen(true);
  }

  function startEdit(sale: SaleRow) {
    const existing = itemsBySale[String(sale.id)] ?? [];
    setEditing(sale);
    setMissing([]);
    setCustomerId(sale.customerId ? String(sale.customerId) : "walkin");
    setStatus(sale.status);
    setPaymentMethod(sale.paymentMethod);
    setDiscount(centsToInput(sale.discountCents));
    setNotes(sale.notes ?? "");
    setLines(
      existing.length
        ? existing.map((item) => ({
            key: uid(),
            productId: item.productId ?? 0,
            quantity: item.quantity,
            unitPriceCents: item.unitPriceCents,
          }))
        : [{ key: uid(), productId: products[0]?.id ?? 0, quantity: 1, unitPriceCents: products[0]?.priceCents ?? 0 }],
    );
    setError(null);
    setModalOpen(true);
  }

  

  // Once every missing choice is made, the warning and red outlines go away.
  const choicesComplete =
    Boolean(customerId && status && paymentMethod) &&
    lines.length > 0 &&
    lines.every((l) => l.productId && l.quantity > 0) &&
    (!buyerTin || /^\d{9}$/.test(buyerTin.replace(/[\s-]/g, "")));
  const shownError = missing.length && choicesComplete ? null : error;

  function addLine() {
    setLines((prev) => [...prev, { key: uid(), productId: 0, quantity: 1, unitPriceCents: 0 }]);
  }

  /** A scanned barcode: add the product, or one more of it. Scale labels set the grams. */
  function onScan(code: string) {
    const hit = matchScan(code, products);
    if (!hit) {
      setError(`No product has the barcode ${code}. Add it to a product under Products (Barcode).`);
      return;
    }
    setError(null);
    const p = hit.product;
    setLines((prev) => {
      if (!hit.weighed) {
        const same = prev.find((l) => l.productId === p.id);
        if (same) return prev.map((l) => (l.key === same.key ? { ...l, quantity: l.quantity + 1 } : l));
      }
      const line = { key: uid(), productId: p.id, quantity: hit.quantity ?? 1, unitPriceCents: p.priceCents };
      const empty = prev.find((l) => !l.productId);
      return empty ? prev.map((l) => (l.key === empty.key ? { ...line, key: l.key } : l)) : [...prev, line];
    });
  }

  async function weigh(key: string) {
    try {
      const grams = await readScale(loadDevices().scale.baudRate);
      setLines((prev) => prev.map((l) => (l.key === key ? { ...l, quantity: grams } : l)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read the scale.");
    }
  }

  /** This till's printer and cash drawer (Settings → Devices), after a sale is saved. */
  async function afterSaleDevices(sale: {
    reference: string;
    customerName: string | null;
    lines: Array<{ name: string; quantity: number; unit?: string; unitCents: number }>;
    totals: { subtotal: number; discountCents: number; taxCents: number; total: number };
  }) {
    const cfg = loadDevices();
    if (cfg.printer.transport === "browser") return;
    const cash = paymentMethod === "cash" && status === "paid";
    const drawer = cfg.drawer.onCash && cash;
    if (!cfg.printer.autoPrint && !drawer) return;
    try {
      const bytes = cfg.printer.autoPrint
        ? receiptBytes(
            {
              company: { name: orgName ?? "", address: company?.address, phone: company?.phone, tin: company?.tin },
              reference: sale.reference,
              date: new Date().toLocaleString(),
              customer: sale.customerName,
              lines: sale.lines,
              subtotalCents: sale.totals.subtotal,
              discountCents: sale.totals.discountCents,
              taxCents: sale.totals.taxCents,
              totalCents: sale.totals.total,
              payment: METHODS.find((m) => m.value === paymentMethod)?.label ?? paymentMethod,
              ...(status === "pending" ? { paidCents: 0, dueCents: sale.totals.total } : {}),
              footer: company?.invoiceNote ?? null,
              money: (c) => formatMoney(c, currency),
            },
            { width: cfg.printer.width, drawer },
          )
        : new EscPos().init().drawerKick().build();
      await sendToPrinter(cfg.printer, bytes);
    } catch (e) {
      setError(`Saved, but the printer didn't respond: ${e instanceof Error ? e.message : "unknown error"}`);
    }
  }

  async function save(overrideCredit = false): Promise<void> {
    // Every choice must be made on purpose before a sale is recorded.
    const gaps: string[] = [];
    if (!customerId) gaps.push("customer");
    if (lines.length === 0 || lines.some((l) => !l.productId)) gaps.push("product");
    if (lines.some((l) => !(l.quantity > 0))) gaps.push("quantity");
    if (!status) gaps.push("status");
    if (!paymentMethod) gaps.push("payment method");
    if (buyerTin && !/^\d{9}$/.test(buyerTin.replace(/[\s-]/g, ""))) gaps.push("buyer TIN (9 digits)");
    setMissing(gaps);
    if (gaps.length) {
      setError(
        gaps.includes("product") && lines.length > 1
          ? `Choose the ${gaps.join(", ")}. Choose a product on every line, or remove the empty line.`
          : `Choose the ${gaps.join(", ")} before recording this sale.`,
      );
      return;
    }
    const valid = lines.filter((l) => l.productId > 0 && l.quantity > 0);
    setSaving(true);
    setError(null);
    const payload = {
      customerId: customerId && customerId !== "walkin" ? customerId : null,
      status,
      paymentMethod,
      discountCents: totals.discountCents,
      taxRateBp,
      notes: notes || null,
      ...(!editing && paidIn && status === "paid" ? { fxCurrency: paidIn, fxAmount: fxReceived } : {}),
      ...(!editing && buyerTin ? { customerTin: buyerTin } : {}),
      ...(overrideCredit ? { overrideCredit: true } : {}),
      ...(!editing && status === "paid" && paymentRef.trim() ? { paymentReference: paymentRef.trim() } : {}),
      items: valid.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        unitPriceCents: l.unitPriceCents,
      })),
    };

    try {
      if (editing) {
        const response = await api<{ sale: Sale; items: SaleItem[] }>(`/api/sales/${editing.id}`, {
          method: "PATCH",
          body: payload,
        });
        setItemsBySale((prev) => ({ ...prev, [String(response.sale.id)]: response.items }));
        setModalOpen(false);
        router.refresh();
      } else {
        const customerName = customers.find((c) => String(c.id) === String(customerId))?.name ?? null;
        const receiptLines = valid.map((l) => ({
          name: products.find((p) => p.id === l.productId)?.name ?? "Item",
          quantity: l.quantity,
          unitCents: l.unitPriceCents,
        }));
        let response: { sale: Sale & { docId: string } };
        try {
          response = await api<{ sale: Sale & { docId: string } }>("/api/sales", {
            method: "POST",
            body: payload,
            offline: { kind: "sale", label: `Sale ${formatMoney(totals.total, currency)}${customerName ? ` to ${customerName}` : ""}`, preview: { totalCents: totals.total } },
          });
        } catch (err) {
          if (!(err instanceof OfflineQueuedError)) throw err;
          // Saved on this device: show it in the list and offer a receipt now.
          const tempRef = `OFFLINE-${err.entry.id.slice(0, 6).toUpperCase()}`;
          const receipt: OfflineReceipt = {
            reference: tempRef,
            company: orgName ?? "",
            date: new Date().toISOString(),
            customer: customerName,
            payment: paymentMethod,
            status,
            lines: receiptLines,
            subtotalCents: totals.subtotal,
            discountCents: totals.discountCents,
            taxCents: totals.taxCents,
            totalCents: totals.total,
            currency,
          };
          list.setItems((prev) => [
            {
              id: -Date.now(),
              reference: tempRef,
              status,
              paymentMethod,
              totalCents: totals.total,
              subtotalCents: totals.subtotal,
              discountCents: totals.discountCents,
              taxCents: totals.taxCents,
              costCents: 0,
              paidCents: status === "paid" ? totals.total : 0,
              soldAt: new Date(),
              customerName,
              soldByName: "Waiting to sync",
              channel: "pos",
              itemCount: valid.length,
              docId: "",
            } as unknown as SaleRow,
            ...prev,
          ]);
          setModalOpen(false);
          setJustSaved(null);
          setOfflineSaved(receipt);
          return;
        }
        const items = valid.map((l) => {
          const product = products.find((p) => p.id === l.productId);
          return {
            id: -Math.random(),
            saleId: response.sale.id,
            productId: l.productId,
            productName: product?.name ?? "",
            quantity: l.quantity,
            unitPriceCents: l.unitPriceCents,
            unitCostCents: 0,
            lineTotalCents: l.quantity * l.unitPriceCents,
          } satisfies SaleItem;
        });
        setItemsBySale((prev) => ({ ...prev, [String(response.sale.id)]: items }));
        setModalOpen(false);
        setJustSaved({ docId: response.sale.docId, reference: response.sale.reference });
        setPaymentRef("");
        void afterSaleDevices({
          reference: response.sale.reference,
          customerName,
          lines: valid.map((l) => {
            const p = products.find((x) => x.id === l.productId);
            return { name: p?.name ?? "Item", quantity: l.quantity, unit: p?.unit, unitCents: l.unitPriceCents };
          }),
          totals,
        });
        router.refresh();
      }
    } catch (err) {
      // Over the customer's credit limit: owners and admins may allow it on purpose.
      if (err instanceof ApiClientError && err.code === "credit_limit" && canManage && !overrideCredit) {
        if (window.confirm(`${err.message}\n\nAllow this sale on credit anyway?`)) {
          setSaving(false);
          return save(true);
        }
      }
      setError(err instanceof Error ? err.message : "Could not save the sale.");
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
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Sales</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {list.items.length} invoices recorded · {formatMoney(summary.revenue, currency)} in view
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ExportButton type="sales" />
          <button type="button" className={btn.primary} onClick={startCreate}>
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M10 4v12M4 10h12" strokeLinecap="round" />
            </svg>
            New sale
          </button>
        </div>
      </header>
      {offlineSaved ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>
            No internet: sale <strong>{offlineSaved.reference}</strong> is saved on this device and will sync by itself. Its invoice number is given when it syncs.
          </span>
          <span className="flex items-center gap-2">
            <button type="button" className={btn.primary} onClick={() => printOfflineReceipt(offlineSaved)}>
              Print receipt
            </button>
            <button type="button" aria-label="Dismiss" className="px-2 text-amber-700 hover:text-amber-900" onClick={() => setOfflineSaved(null)}>
              ✕
            </button>
          </span>
        </div>
      ) : null}
      {justSaved ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <span>
            Sale <strong>{justSaved.reference}</strong> recorded.
          </span>
          <span className="flex items-center gap-2">
            <a href={`/invoice/${justSaved.docId}?print=1`} target="_blank" rel="noopener" className={btn.primary}>
              Print invoice
            </a>
            <a href={`/invoice/${justSaved.docId}?size=receipt&print=1`} target="_blank" rel="noopener" className={btn.outline}>
              Print receipt
            </a>
            <button
              type="button"
              aria-label="Dismiss"
              className="px-2 text-emerald-700 hover:text-emerald-900"
              onClick={() => setJustSaved(null)}
            >
              ✕
            </button>
          </span>
        </div>
      ) : null}

      {canUseReports ? (
        <Card>
          <SectionHeader
            title="Sales performance"
            description="Monthly revenue across the last 12 months."
            action={
              <div className="flex items-center gap-2">
                <select
                  className={`${inputClass} w-auto py-1.5 text-xs`}
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                >
                  <option value="all">All months</option>
                  {months.map((m) => (
                    <option key={m} value={m}>
                      {monthLabel(m)}
                    </option>
                  ))}
                </select>
              </div>
            }
          />
          <div className="mt-6">
            <RevenueChart data={series.slice(-8)} />
          </div>
        </Card>
      ) : (
        <Card className="border-dashed">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold tracking-tight text-slate-900">Sales analytics</h3>
                <Badge tone="amber">Pro feature</Badge>
              </div>
              <p className="mt-1 text-sm text-slate-500">
                Monthly trend charts, margin breakdowns and exports are available on paid plans.
              </p>
            </div>
            <Link href="/dashboard/subscription" className={btn.primary}>
              Upgrade
            </Link>
          </div>
        </Card>
      )}

      <div className="stat-strip grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Revenue (view)", value: formatMoney(summary.revenue, currency) },
          { label: "Gross profit", value: formatMoney(summary.profit, currency) },
          { label: "Outstanding", value: formatMoney(summary.outstanding, currency) },
          { label: "Invoices", value: String(summary.count) },
        ].map((stat) => (
          <Card key={stat.label}>
            <p className="text-xs font-medium text-slate-400">{stat.label}</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{stat.value}</p>
          </Card>
        ))}
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-5 py-4">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Search invoice, customer or rep…"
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
              icon="🧾"
              title="No sales recorded"
              description="Create your first invoice — stock levels update automatically when a sale is paid."
              action={
                <button type="button" className={btn.primary} onClick={startCreate}>
                  Record a sale
                </button>
              }
            />
          ) : (
            <EmptyState
              icon="🔍"
              title="No invoices match"
              description="Adjust the search term, status or month filter."
              action={
                <button
                  type="button"
                  className={btn.outline}
                  onClick={() => {
                    setQuery("");
                    setStatusFilter("all");
                    setMonthFilter("all");
                  }}
                >
                  Reset filters
                </button>
              }
            />
          )
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Invoice</th>
                  <th className="px-3 py-3">Customer</th>
                  <th className="px-3 py-3">Date</th>
                  <th className="px-3 py-3">Payment</th>
                  <th className="px-3 py-3 text-right">Items</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="rows-enter divide-y divide-slate-100/80">
                {filtered.map((sale) => (
                  <tr key={sale.id} className="transition hover:bg-white/50">
                    <td className="px-5 py-3.5">
                      <p className="tabular-nums text-xs font-semibold text-slate-700">{sale.reference}</p>
                      <p className="text-[11px] text-slate-400">
                        {sale.channel === "online" ? <span className="font-semibold text-sky-600">Online shop</span> : (sale.soldByName ?? "—")}
                      </p>
                      {sale.channel === "online" ? (
                        <span className="mt-1 block">
                          <CustomerTrust account={Boolean(sale.shopCustomerId)} verified={Boolean(sale.shopperVerifiedAt)} earlier={Number(sale.earlierOrders ?? 0)} noun="order" />
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-3.5">
                      <p className="truncate font-semibold text-slate-800">{sale.customerName ?? "Walk-in"}</p>
                      {sale.deliveryAddress ? <p className="max-w-56 truncate text-[11px] text-slate-500">{sale.deliveryAddress}</p> : null}
                    </td>
                    <td className="px-3 py-3.5 text-xs text-slate-500">{formatDate(sale.soldAt)}</td>
                    <td className="px-3 py-3.5">
                      <Badge tone="slate">{titleize(sale.paymentMethod)}</Badge>
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-xs text-slate-600">{sale.itemCount}</td>
                    <td className="px-3 py-3.5 text-right">
                      <p className="font-semibold text-slate-900">{formatMoney(sale.totalCents, currency)}</p>
                      {sale.discountCents > 0 ? (
                        <p className="text-[11px] text-slate-400">−{formatMoney(sale.discountCents, currency)} disc.</p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(sale.status)}`}
                      >
                        {titleize(sale.status)}
                      </span>
                      {sale.status === "pending" && sale.paidCents > 0 && sale.paidCents < sale.totalCents ? (
                        <p className="mt-1 text-[11px] font-semibold text-amber-700">
                          Paid {formatMoney(sale.paidCents, currency)} · {formatMoney(sale.totalCents - sale.paidCents, currency)} due
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <a
                        href={`/invoice/${sale.docId}`}
                        target="_blank"
                        rel="noopener"
                        className={btn.tiny}
                        title="Open a printable invoice (save as PDF from the print dialog)"
                      >
                        Invoice
                      </a>
                      {sale.status === "pending" && sale.paidCents < sale.totalCents ? (
                        <button type="button" className={`${btn.tiny} text-emerald-700`} onClick={() => setPayingFor(sale)}>
                          Pay
                        </button>
                      ) : null}
                      <button type="button" className={btn.tiny} onClick={() => startEdit(sale)}>
                        Edit
                      </button>
                      {canManage ? (
                        <button
                          type="button"
                          className={btn.tinyDanger}
                          onClick={() => setDeleting(sale)}
                          disabled={list.isBusy(sale.id)}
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
        title={editing ? `Edit ${editing.reference}` : "New sale"}
        description={editing ? "Stock movements are reconciled automatically." : "Deducts stock for every line item."}
        width="max-w-3xl"
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={btn.primary} onClick={() => void save()} disabled={saving}>
              {saving ? <Spinner /> : null}
              {editing ? "Save changes" : totals.total > 0 ? `Record sale · ${formatMoney(totals.total, currency)}` : "Record sale"}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Customer" hint="Pick “Walk-in” if there's no name">
              <select
                className={`${inputClass} ${missing.includes("customer") && !customerId ? "ring-2 ring-rose-400" : ""}`}
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value);
                  // A customer with a saved TIN brings it along; it can still be changed.
                  const saved = customers.find((c) => String(c.id) === e.target.value)?.tin;
                  setBuyerTin(saved ?? "");
                }}
                aria-invalid={missing.includes("customer") && !customerId}
              >
                <option value="" disabled>
                  Choose customer…
                </option>
                <option value="walkin">Walk-in customer (no name)</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.name}
                    {customer.tier === "vip" ? " ★" : ""}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Sale date" hint="Set automatically">
              <p className={`${inputClass} bg-slate-50 text-slate-600`} aria-readonly="true">
                {editing ? formatDate(editing.soldAt) : `Today, ${formatDate(new Date())}`}
              </p>
            </Field>
            <Field label="Status">
              <select
                className={`${inputClass} ${missing.includes("status") && !status ? "ring-2 ring-rose-400" : ""}`}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                aria-invalid={missing.includes("status") && !status}
              >
                <option value="" disabled>
                  Choose status…
                </option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {titleize(s)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Payment method">
              <select
                className={`${inputClass} ${missing.includes("payment method") && !paymentMethod ? "ring-2 ring-rose-400" : ""}`}
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                aria-invalid={missing.includes("payment method") && !paymentMethod}
              >
                <option value="" disabled>
                  Choose payment method…
                </option>
                {METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {!editing && status === "paid" && ["card", "mobile_money", "wallet"].includes(paymentMethod) ? (
            <Field label={paymentMethod === "card" ? "Approval code (from the card machine)" : "MoMo transaction ID"} hint="Optional · to match payments later">
              <input className={`${inputClass} font-mono`} maxLength={80} value={paymentRef} onChange={(e) => setPaymentRef(e.target.value)} placeholder={paymentMethod === "card" ? "e.g. 123456" : "e.g. 12345678901"} />
            </Field>
          ) : null}

          {!editing && ebmMode !== "off" ? (
            <Field label="Buyer TIN" hint="Optional · for a VAT tax receipt">
              <input
                className={`${inputClass} ${missing.includes("buyer TIN (9 digits)") ? "ring-2 ring-rose-400" : ""}`}
                value={buyerTin}
                onChange={(e) => setBuyerTin(e.target.value.replace(/[^\d\s-]/g, "").slice(0, 11))}
                inputMode="numeric"
                placeholder="9 digits"
                aria-label="Buyer TIN"
              />
            </Field>
          ) : null}

          {!editing && status === "paid" && rates.length > 0 ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Paid in">
                <select className={inputClass} value={paidIn} onChange={(e) => setPaidIn(e.target.value)}>
                  <option value="">{currency}</option>
                  {rates.map((r) => (
                    <option key={r.currency} value={r.currency}>
                      {r.currency}
                    </option>
                  ))}
                </select>
              </Field>
              {paidIn ? (
                <Field label={`Amount received in ${paidIn}`} hint={`1 ${paidIn} = ${fxRate.toLocaleString("en-US", { maximumSignificantDigits: 6 })} ${currency}`}>
                  <input className={inputClass} value={fxReceived} onChange={(e) => setFxReceived(e.target.value)} inputMode="decimal" placeholder={fxRate ? (totals.total / fxRate / 100).toFixed(2) : ""} />
                </Field>
              ) : null}
              {paidIn && fxRate ? (
                <p className="text-sm text-slate-600 sm:col-span-2" aria-live="polite">
                  Total is {formatMoney(Math.ceil(totals.total / fxRate), paidIn)}.{" "}
                  {fxReceivedCents > 0
                    ? fxInBase >= totals.total
                      ? <strong className="text-emerald-700">Change: {formatMoney(fxInBase - totals.total, currency)}</strong>
                      : <strong className="text-rose-700">Short by {formatMoney(totals.total - fxInBase, currency)}</strong>
                    : null}
                </p>
              ) : null}
            </div>
          ) : null}

          <div>
            <div className="mb-2">
              <ScanBox onCode={onScan} compact placeholder="Scan a barcode (or type it and press Enter)" />
            </div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold text-slate-700">Line items</p>
              <button type="button" className={btn.tiny} onClick={addLine}>
                + Add line
              </button>
            </div>
            <div className="space-y-2">
              {lines.map((line) => {
                const product = products.find((p) => p.id === line.productId);
                return (
                  <div key={line.key} className="grid grid-cols-12 items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
                    <select
                      className={`${inputClass} col-span-12 py-1.5 text-sm sm:col-span-5 ${missing.includes("product") && !line.productId ? "ring-2 ring-rose-400" : ""}`}
                      value={line.productId}
                      aria-invalid={missing.includes("product") && !line.productId}
                      onChange={(e) => {
                        const id = Number(e.target.value);
                        const next = products.find((p) => p.id === id);
                        setLines((prev) =>
                          prev.map((l) =>
                            l.key === line.key
                              ? { ...l, productId: id, unitPriceCents: next?.priceCents ?? l.unitPriceCents }
                              : l,
                          ),
                        );
                      }}
                    >
                      <option value={0} disabled>
                        Choose product…
                      </option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {p.stockQty} in stock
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
                      className={`${inputClass} col-span-5 py-1.5 text-sm sm:col-span-3`}
                      value={(line.unitPriceCents / 100).toFixed(2)}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l) =>
                            l.key === line.key
                              ? { ...l, unitPriceCents: Math.max(0, Math.round((Number(e.target.value) || 0) * 100)) }
                              : l,
                          ),
                        )
                      }
                    />
                    <div className="col-span-2 flex items-center justify-end gap-1 sm:col-span-2">
                      {product?.unit === "g" ? (
                        <button type="button" className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50" onClick={() => void weigh(line.key)} title="Read the weight from the scale">
                          ⚖ Weigh
                        </button>
                      ) : null}
                      <span className="tabular-nums text-xs font-semibold text-slate-700">
                        {formatMoney(line.quantity * line.unitPriceCents, currency)}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="col-span-1 text-slate-400 transition hover:text-rose-600"
                      onClick={() => setLines((prev) => (prev.length > 1 ? prev.filter((l) => l.key !== line.key) : prev))}
                      aria-label="Remove line"
                    >
                      <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M5 5l10 10M15 5L5 15" strokeLinecap="round" />
                      </svg>
                    </button>
                    {product && line.quantity > product.stockQty ? (
                      <p className="col-span-12 text-[11px] font-medium text-amber-600">
                        Only {product.stockQty} {product.unit} of {product.name} in stock — this sale will take it
                        negative unless you restock.
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Discount" hint="Amount">
              <input
                className={inputClass}
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                inputMode="decimal"
              />
            </Field>
            <Field label="Notes" hint="Optional">
              <input
                className={inputClass}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery instructions, PO reference…"
              />
            </Field>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Subtotal</dt>
                <dd className="font-semibold text-slate-900">{formatMoney(totals.subtotal, currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Discount</dt>
                <dd className="font-semibold text-rose-600">−{formatMoney(totals.discountCents, currency)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Tax ({(taxRateBp / 100).toFixed(2)}%)</dt>
                <dd className="font-semibold text-slate-900">{formatMoney(totals.taxCents, currency)}</dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2">
                <dt className="font-semibold text-slate-900">Total</dt>
                <dd className="text-lg font-semibold text-slate-900">{formatMoney(totals.total, currency)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-[11px] text-slate-400">
              {editing
                ? "Editing recalculates stock: previous quantities are returned and the new ones reserved."
                : `Recording a paid sale removes ${lines.reduce((sum, l) => sum + l.quantity, 0)} units from stock. Your plan allows ${monthlyLimit >= 100000 ? "unlimited" : monthlyLimit} paid sales per month.`}
            </p>
          </div>

          {shownError ? (
            <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">
              {shownError}
            </p>
          ) : null}
        </div>
      </Modal>

      {payingFor ? (
        <RecordPaymentModal
          sourceType="sale"
          sourceId={payingFor.id}
          reference={payingFor.reference}
          totalCents={payingFor.totalCents}
          paidCents={payingFor.paidCents}
          currency={currency}
          onClose={() => setPayingFor(null)}
          onRecorded={({ paidCents, state }) => {
            const id = payingFor.id;
            list.setItems((prev) => prev.map((s) => (s.id === id ? { ...s, paidCents, status: state === "paid" && s.channel !== "online" ? "paid" : s.status } : s)));
            setPayingFor(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete sale?"
        message={`${deleting?.reference} will be deleted and the stock it reserved returned to inventory.`}
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
        busy={deleting ? list.isBusy(deleting.id) : false}
      />
    </div>
  );
}
