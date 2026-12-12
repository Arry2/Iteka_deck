"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { PRODUCT_KEYS, PRODUCTS, type ProductKey } from "@/lib/access";
import { btn, Card, Spinner, useToast } from "@/components/ui";

/** Settings → Your platform: which Itekadeck products this company uses. */
export function PlatformCard({ initial, canEdit }: { initial: ProductKey[]; canEdit: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [products, setProducts] = useState<ProductKey[]>(initial);
  const [saving, setSaving] = useState(false);
  const dirty = products.slice().sort().join() !== initial.slice().sort().join();

  async function save() {
    setSaving(true);
    try {
      await api("/api/org/products", { method: "PATCH", body: { products } });
      toast.push({ title: "Your platform was updated", description: products.map((p) => PRODUCTS[p].name).join(" · "), tone: "success" });
      router.refresh();
    } catch (e) {
      toast.push({ title: "Couldn't update", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">Your platform</h2>
          <p className="mt-1 text-sm text-slate-500">The Itekadeck products your company uses. Your team only sees what&apos;s switched on.</p>
        </div>
        {canEdit && dirty ? (
          <button type="button" className={btn.primary} onClick={save} disabled={saving || products.length === 0}>
            {saving ? <Spinner /> : null}
            Save
          </button>
        ) : null}
      </div>
      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {PRODUCT_KEYS.map((key) => {
          const p = PRODUCTS[key];
          const on = products.includes(key);
          return (
            <button
              key={key}
              type="button"
              disabled={!canEdit}
              aria-pressed={on}
              onClick={() => setProducts((list) => (on ? list.filter((k) => k !== key) : [...list, key]))}
              className={`press flex flex-col items-start gap-2 rounded-xl p-4 text-left ring-1 transition-all duration-300 disabled:cursor-default ${
                on ? "bg-indigo-50/90 shadow-lg shadow-indigo-500/10 ring-2 ring-indigo-500" : "bg-white/60 ring-slate-200 hover:ring-indigo-200"
              }`}
            >
              <div className="flex w-full items-center justify-between">
                <span className="text-2xl">{p.icon}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${on ? "bg-indigo-600 text-white" : "bg-slate-200 text-slate-500"}`}>{on ? "ON" : "OFF"}</span>
              </div>
              <span className="text-sm font-semibold text-slate-900">{p.name}</span>
              <span className="text-xs text-slate-500">{p.tagline}</span>
            </button>
          );
        })}
      </div>
      {!canEdit ? <p className="mt-3 text-xs text-slate-400">Only the owner can change this.</p> : null}
    </Card>
  );
}
