"use client";

import { UiIcon } from "@/components/icons";
import Link from "next/link";
import { useState } from "react";
import { btn, Card, Spinner, useToast } from "@/components/ui";

/** Settings → AI: what's included, this month's use, and the website chat switch. */
export function AiCard({
  enabled,
  included,
  planName,
  allowance,
  hasWebsite,
  canEdit,
  storefrontHelper: initialHelper,
}: {
  enabled: boolean;
  included: boolean;
  planName: string;
  allowance: { used: number; limit: number; left: number } | null;
  hasWebsite: boolean;
  canEdit: boolean;
  storefrontHelper: boolean;
}) {
  const toast = useToast();
  const [helper, setHelper] = useState(initialHelper);
  const [saving, setSaving] = useState(false);

  async function toggle(next: boolean) {
    setSaving(true);
    try {
      const res = await fetch("/api/ai/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ storefrontHelper: next }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't save.");
      setHelper(next);
      toast.push({ title: next ? "Website chat helper is on" : "Website chat helper is off", tone: "success" });
    } catch (e) {
      toast.push({ title: e instanceof Error ? e.message : "Couldn't save.", tone: "error" });
    } finally {
      setSaving(false);
    }
  }

  const pct = allowance && allowance.limit ? Math.min(100, Math.round((allowance.used / allowance.limit) * 100)) : 0;

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            <UiIcon name="spark" className="mr-1 inline size-4 align-[-3px]" />AI features
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            The AI assistant, receipt checks on Payment checks, “Write with AI” for product and vehicle descriptions, and a chat helper on your website.
          </p>
        </div>
        {included && enabled ? (
          <Link href="/dashboard/assistant" className={btn.outline}>
            Open assistant
          </Link>
        ) : null}
      </div>

      {!included ? (
        <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-200">
          Included in Pro and Business. You&apos;re on {planName}.{" "}
          <Link href="/dashboard/subscription" className="font-semibold underline">
            See plans
          </Link>
        </p>
      ) : !enabled ? (
        <p className="mt-4 rounded-xl bg-slate-100 p-3 text-sm text-slate-600 ring-1 ring-slate-200">AI isn&apos;t switched on for Itekadeck yet. It will appear here when it is.</p>
      ) : (
        <div className="mt-4 space-y-4">
          {allowance ? (
            <div>
              <div className="flex justify-between text-sm">
                <span className="text-slate-600">AI answers this month</span>
                <span className="font-semibold text-slate-900">
                  {allowance.used.toLocaleString("en-US")} of {allowance.limit.toLocaleString("en-US")}
                </span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-200/70" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="AI answers used this month">
                <div className={`h-full rounded-full ${pct >= 90 ? "bg-rose-500" : pct >= 70 ? "bg-amber-500" : "bg-indigo-600"}`} style={{ width: `${pct}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-slate-500">Each question, receipt check, written description or website chat answer counts as one. Starts again on the 1st.</p>
            </div>
          ) : null}
          {hasWebsite ? (
            <label className="flex items-start gap-3 rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-200">
              <input type="checkbox" className="mt-0.5 size-4 accent-indigo-600" checked={helper} disabled={!canEdit || saving} onChange={(e) => toggle(e.target.checked)} />
              <span>
                <span className="font-semibold text-slate-900">Chat helper on my website {saving ? <Spinner className="ml-1 inline size-3" /> : null}</span>
                <span className="block text-xs text-slate-500">
                  Visitors can ask about your products, prices, vehicles and dates, and check their order with its reference and phone number. It only uses what your website already shows.
                  {!canEdit ? " Only owners and admins can change this." : ""}
                </span>
              </span>
            </label>
          ) : null}
        </div>
      )}
    </Card>
  );
}
