"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { btn, Card, Field, inputClass, Spinner, useToast } from "@/components/ui";

export type Features = {
  ebmMode: "off" | "training" | "live";
  ebmVsdcUrl: string;
  ebmBranchId: string;
  ebmDeviceNo: string;
  tin: string;
  whatsappNumber: string;
  whatsappOrdering: boolean;
  shopCurrencies: string[];
};

const FOREIGN = ["RWF", "USD", "EUR", "GBP", "KES", "UGX", "TZS", "BIF", "CDF", "ZAR", "AED", "CNY"];

async function save(patch: Record<string, unknown>) {
  const res = await fetch("/api/settings/features", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Couldn't save.");
  return data as { features?: Features; ok?: boolean; message?: string };
}

/** Settings → Tax receipts (RRA EBM). */
export function TaxReceiptsCard({ initial, canEdit }: { initial: Features; canEdit: boolean }) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState<"save" | "test" | null>(null);

  async function onSave() {
    setBusy("save");
    try {
      const out = await save({ ebmMode: f.ebmMode, ebmVsdcUrl: f.ebmVsdcUrl, ebmBranchId: f.ebmBranchId, ebmDeviceNo: f.ebmDeviceNo });
      if (out.features) setF(out.features);
      toast.push({ title: "Tax receipt settings saved", tone: "success" });
    } catch (e) {
      toast.push({ title: e instanceof Error ? e.message : "Couldn't save.", tone: "error" });
    } finally {
      setBusy(null);
    }
  }
  async function onTest() {
    setBusy("test");
    try {
      const out = await save({ action: "test_vsdc" });
      toast.push({ title: out.message ?? (out.ok ? "The VSDC answered" : "The VSDC didn't answer"), tone: out.ok ? "success" : "error" });
    } catch (e) {
      toast.push({ title: e instanceof Error ? e.message : "Couldn't reach the VSDC.", tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <h2 className="text-base font-semibold tracking-tight text-slate-900">Tax receipts (RRA EBM)</h2>
      <p className="mt-1 max-w-2xl text-sm text-slate-500">
        Every paid sale gets a tax receipt with its tax band, the receipt signature and a QR code. Live receipts are signed by your RRA-certified VSDC. Use training mode
        to try it first: training receipts say clearly that they are not tax receipts.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Mode">
          <select className={inputClass} value={f.ebmMode} disabled={!canEdit} onChange={(e) => setF({ ...f, ebmMode: e.target.value as Features["ebmMode"] })}>
            <option value="off">Off</option>
            <option value="training">Training (not tax receipts)</option>
            <option value="live">Live (signed by my VSDC)</option>
          </select>
        </Field>
        <Field label="TIN" hint="Change it in Company details">
          <input className={inputClass} value={f.tin || "Not set"} readOnly />
        </Field>
        <Field label="Branch id" hint="00 for the head office">
          <input className={inputClass} value={f.ebmBranchId} disabled={!canEdit} onChange={(e) => setF({ ...f, ebmBranchId: e.target.value })} />
        </Field>
        <Field label="Device number" hint="From RRA when the device is registered">
          <input className={inputClass} value={f.ebmDeviceNo} disabled={!canEdit} onChange={(e) => setF({ ...f, ebmDeviceNo: e.target.value })} />
        </Field>
        <Field label="VSDC address" hint="Given by your certified EBM provider" className="sm:col-span-2">
          <input className={inputClass} value={f.ebmVsdcUrl} placeholder="https://…" disabled={!canEdit} onChange={(e) => setF({ ...f, ebmVsdcUrl: e.target.value })} />
        </Field>
      </div>
      {f.ebmMode === "live" && !f.tin ? <p className="mt-3 text-sm text-amber-700">Add your TIN in Company details before turning on live receipts.</p> : null}
      {canEdit ? (
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btn.primary} disabled={busy !== null} onClick={onSave}>
            {busy === "save" ? <Spinner /> : null} Save
          </button>
          <button type="button" className={btn.outline} disabled={busy !== null || !initial.ebmVsdcUrl} onClick={onTest} title={initial.ebmVsdcUrl ? "" : "Save the VSDC address first"}>
            {busy === "test" ? <Spinner /> : null} Test connection
          </button>
        </div>
      ) : null}
      <p className="mt-3 text-xs text-slate-500">
        Set each product&apos;s tax band (A exempt, B 18% VAT, C zero-rated, D non-VAT) on the product form. Live receipts need your business and device to be
        registered with RRA.
      </p>
    </Card>
  );
}

/** Settings → WhatsApp ordering, website currencies and the shop QR code. */
export function WhatsappQrCard({ initial, canEdit, shopUrl, companyName, baseCurrency }: { initial: Features; canEdit: boolean; shopUrl: string | null; companyName: string; baseCurrency: string }) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (shopUrl) QRCode.toDataURL(shopUrl, { margin: 2, width: 720, errorCorrectionLevel: "M" }).then(setQr).catch(() => setQr(null));
  }, [shopUrl]);

  async function onSave() {
    setBusy(true);
    try {
      const out = await save({ whatsappNumber: f.whatsappNumber, whatsappOrdering: f.whatsappOrdering, shopCurrencies: f.shopCurrencies });
      if (out.features) setF(out.features);
      toast.push({ title: "Saved", tone: "success" });
    } catch (e) {
      toast.push({ title: e instanceof Error ? e.message : "Couldn't save.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function downloadSvg() {
    if (!shopUrl) return;
    const svg = await QRCode.toString(shopUrl, { type: "svg", margin: 2, errorCorrectionLevel: "M" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    a.download = "shop-qr.svg";
    a.click();
  }

  function printPoster() {
    if (!qr || !shopUrl) return;
    const w = window.open("", "_blank", "width=640,height=900");
    if (!w) return;
    const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    w.document.write(`<!doctype html><html><head><title>${esc(companyName)} QR</title><style>
      @page{size:A5;margin:12mm}body{font-family:system-ui,sans-serif;text-align:center;color:#111;margin:0;padding:24px}
      h1{font-size:30px;margin:8px 0 4px}p{font-size:17px;margin:4px 0;color:#333}img{width:78%;max-width:420px;margin:18px auto;display:block}
      .u{font-size:13px;color:#555;word-break:break-all}</style></head><body>
      <h1>${esc(companyName)}</h1><p>Scan to see our products and order${f.whatsappOrdering ? " on WhatsApp" : ""}</p>
      <img src="${qr}" alt=""><p class="u">${esc(shopUrl)}</p><script>onload=()=>setTimeout(()=>print(),300)</script></body></html>`);
    w.document.close();
  }

  return (
    <Card>
      <h2 className="text-base font-semibold tracking-tight text-slate-900">WhatsApp, QR code and currencies</h2>
      <p className="mt-1 max-w-2xl text-sm text-slate-500">
        Customers can send their order to your WhatsApp. The order is saved in Itekadeck first, and the message has the order number, items, total and tracking link.
      </p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="WhatsApp number" hint="With the country code">
          <input className={inputClass} value={f.whatsappNumber} placeholder="+250 788 123 456" inputMode="tel" disabled={!canEdit} onChange={(e) => setF({ ...f, whatsappNumber: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm text-slate-700">
          <input type="checkbox" checked={f.whatsappOrdering} disabled={!canEdit} onChange={(e) => setF({ ...f, whatsappOrdering: e.target.checked })} className="size-4" />
          Show “Order on WhatsApp” on my website
        </label>
      </div>
      <fieldset className="mt-4">
        <legend className="text-[13px] font-medium text-slate-800">Also show prices in</legend>
        <p className="text-xs text-slate-500">Approximate, from your exchange rates. Customers still pay in {baseCurrency}.</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {FOREIGN.filter((c) => c !== baseCurrency).map((c) => {
            const on = f.shopCurrencies.includes(c);
            return (
              <button
                key={c}
                type="button"
                disabled={!canEdit}
                aria-pressed={on}
                onClick={() => setF({ ...f, shopCurrencies: on ? f.shopCurrencies.filter((x) => x !== c) : [...f.shopCurrencies, c].slice(0, 6) })}
                className={`rounded-full px-3 py-1 text-sm ring-1 ${on ? "bg-[var(--accent,#0f766e)] text-white ring-transparent" : "bg-white text-slate-700 ring-slate-300"}`}
              >
                {c}
              </button>
            );
          })}
        </div>
      </fieldset>
      {canEdit ? (
        <button type="button" className={`${btn.primary} mt-4`} disabled={busy} onClick={onSave}>
          {busy ? <Spinner /> : null} Save
        </button>
      ) : null}

      <div className="mt-6 border-t border-slate-200 pt-5">
        <h3 className="text-sm font-semibold text-slate-900">Your website QR code</h3>
        {shopUrl && qr ? (
          <div className="mt-3 flex flex-wrap items-center gap-5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qr} alt="QR code for your website" width={148} height={148} className="rounded-lg ring-1 ring-slate-200" />
            <div className="space-y-2 text-sm">
              <p className="text-slate-600">Put it on your counter, door, vehicles or flyers. It opens {shopUrl}</p>
              <div className="flex flex-wrap gap-2">
                <a href={qr} download="shop-qr.png" className={btn.outline}>
                  Download PNG
                </a>
                <button type="button" className={btn.outline} onClick={downloadSvg}>
                  Download SVG
                </button>
                <button type="button" className={btn.outline} onClick={printPoster}>
                  Print poster
                </button>
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-500">Turn on your website to get its QR code.</p>
        )}
      </div>
      <p className="mt-4 text-xs text-slate-500">
        <Link href="/dashboard/exchange-rates" className="font-semibold underline">
          Exchange rates
        </Link>{" "}
        are updated every day; you can type in the bank&apos;s rate instead.
      </p>
    </Card>
  );
}
