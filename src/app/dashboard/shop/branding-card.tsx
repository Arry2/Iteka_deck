"use client";

import { useState } from "react";
import { api } from "@/lib/client";
import { btn, Card, Field, inputClass, Spinner, useToast } from "@/components/ui";
import { ImageUploader, type UploadedImage } from "@/components/image-uploader";

const SWATCHES = ["#4f46e5", "#7c3aed", "#db2777", "#dc2626", "#ea580c", "#ca8a04", "#16a34a", "#0d9488", "#0284c7", "#0f172a"];

/** Make the website look like the company: logo, colour, wording and address. */
export function BrandingCard({
  slug: initialSlug,
  companyName,
  initial,
  canBrand,
  canEditText,
  cta = "Shop now",
}: {
  slug: string;
  companyName: string;
  initial: { brandColor: string; shopHeadline: string; shopAbout: string; shopPaymentInstructions: string; logo: UploadedImage[] };
  canBrand: boolean;
  canEditText: boolean;
  cta?: string;
}) {
  const toast = useToast();
  const [form, setForm] = useState(initial);
  const [slug, setSlug] = useState(initialSlug);
  const [savedSlug, setSavedSlug] = useState(initialSlug);
  const [saving, setSaving] = useState<string | null>(null);
  const color = /^#[0-9a-fA-F]{6}$/.test(form.brandColor) ? form.brandColor : "#4f46e5";

  async function saveBrand() {
    setSaving("brand");
    try {
      await api("/api/storefront/settings", { method: "PATCH", body: { brandColor: color, shopHeadline: form.shopHeadline, shopAbout: form.shopAbout, shopPaymentInstructions: form.shopPaymentInstructions } });
      toast.push({ title: "Branding saved", tone: "success" });
    } catch (e) {
      toast.push({ title: "Couldn't save", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setSaving(null);
    }
  }
  async function saveSlug() {
    setSaving("slug");
    try {
      const res = await api<{ slug: string }>("/api/storefront/slug", { method: "PATCH", body: { slug } });
      setSlug(res.slug);
      setSavedSlug(res.slug);
      toast.push({ title: "Website address changed", description: `/shop/${res.slug}`, tone: "success" });
    } catch (e) {
      toast.push({ title: "Couldn't change the address", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setSaving(null);
    }
  }

  return (
    <Card>
      <h2 className="text-base font-semibold tracking-tight text-slate-900">Branding</h2>
      <p className="mt-1 text-sm text-slate-500">Your website, your brand — customers see your name, logo and colours, not ours.</p>

      {/* Live preview */}
      <div className="mt-4 overflow-hidden rounded-2xl ring-1 ring-slate-200">
        <div className="flex items-center justify-between gap-3 bg-white/80 px-4 py-3">
          <div className="flex items-center gap-2.5">
            {form.logo[0] ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={form.logo[0].url} alt="" className="size-9 rounded-xl object-cover ring-1 ring-slate-200" />
            ) : (
              <span className="flex size-9 items-center justify-center rounded-xl text-sm font-black text-white" style={{ background: color }}>
                {companyName.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase()}
              </span>
            )}
            <span className="font-bold text-slate-900">{companyName}</span>
          </div>
          <span className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white shadow" style={{ background: `linear-gradient(90deg, ${color}, ${color}cc)` }}>
            {cta}
          </span>
        </div>
        <div className="px-4 py-5" style={{ background: `linear-gradient(135deg, ${color}14, transparent)` }}>
          <p className="text-lg font-black tracking-tight text-slate-900">{form.shopHeadline || "Your headline appears here"}</p>
          <p className="mt-1 line-clamp-2 text-xs text-slate-500">{form.shopAbout || "A short paragraph about your company."}</p>
        </div>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-[auto_1fr]">
        <div className="w-28">
          <p className="mb-1.5 text-xs font-semibold tracking-wide text-slate-700 uppercase">Logo</p>
          {canBrand ? (
            <ImageUploader ownerType="logo" initial={form.logo} onChange={(logo) => setForm((f) => ({ ...f, logo }))} compact />
          ) : (
            <p className="text-xs text-slate-400">Owners and admins can change the logo.</p>
          )}
        </div>
        <div className="space-y-4">
          <Field label="Brand colour">
            <div className="flex flex-wrap items-center gap-2">
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  disabled={!canEditText}
                  onClick={() => setForm((f) => ({ ...f, brandColor: c }))}
                  aria-label={`Use ${c}`}
                  className={`size-7 rounded-full shadow-inner ring-2 transition ${color.toLowerCase() === c ? "scale-110 ring-slate-900" : "ring-white hover:scale-105"}`}
                  style={{ background: c }}
                />
              ))}
              <input
                type="color"
                value={color}
                disabled={!canEditText}
                onChange={(e) => setForm((f) => ({ ...f, brandColor: e.target.value }))}
                className="h-7 w-10 cursor-pointer rounded border-0 bg-transparent p-0"
                aria-label="Custom colour"
              />
            </div>
          </Field>
          <Field label="Headline" hint="big text at the top of your website">
            <input className={inputClass} maxLength={120} disabled={!canEditText} value={form.shopHeadline} onChange={(e) => setForm((f) => ({ ...f, shopHeadline: e.target.value }))} placeholder="Trucks and vans for every job" />
          </Field>
          <Field label="About your company" hint="optional">
            <textarea className={`${inputClass} min-h-20`} maxLength={2000} disabled={!canEditText} value={form.shopAbout} onChange={(e) => setForm((f) => ({ ...f, shopAbout: e.target.value }))} placeholder="Since 2015 we've moved goods across Rwanda…" />
          </Field>
          <Field label="How customers pay you ahead" hint="shown when they send proof of payment">
            <textarea
              className={`${inputClass} min-h-20`}
              maxLength={1000}
              disabled={!canEditText}
              value={form.shopPaymentInstructions}
              onChange={(e) => setForm((f) => ({ ...f, shopPaymentInstructions: e.target.value }))}
              placeholder={"MoMo Pay code 123456 — name: Iteka Logistics Ltd\nBank of Kigali 000-123456789-00 (Iteka Logistics Ltd)"}
            />
          </Field>
          {canEditText ? (
            <button type="button" className={btn.accent} onClick={saveBrand} disabled={Boolean(saving)}>
              {saving === "brand" ? <Spinner /> : null}
              Save branding
            </button>
          ) : null}
        </div>
      </div>

      <div className="mt-6 border-t border-white/60 pt-5">
        <Field label="Website address" hint="your customers' link">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-slate-500">/shop/</span>
            <input
              className={`${inputClass} max-w-xs font-mono`}
              value={slug}
              disabled={!canBrand}
              onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
              placeholder="kfl-logistics"
            />
            {canBrand && slug !== savedSlug ? (
              <button type="button" className={btn.outline} onClick={saveSlug} disabled={Boolean(saving)}>
                {saving === "slug" ? <Spinner /> : null}
                Change address
              </button>
            ) : null}
          </div>
        </Field>
        <p className="mt-1.5 text-[11px] text-slate-400">Old links stop working when you change it — update anything you&apos;ve shared.</p>
      </div>
    </Card>
  );
}
