"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CURRENCIES, formatDate, titleize } from "@/lib/format";
import { api } from "@/lib/client";
import { PLANS } from "@/lib/plans";
import {
  Badge,
  btn,
  Card,
  Field,
  inputClass,
  SectionHeader,
  Spinner,
  useToast,
} from "@/components/ui";


export function SettingsClient({
  user,
  plan,
  planName,
  grantedByOwner,
  canEditWorkspace,
  settings,
  paymentCount,
}: {
  user: {
    name: string;
    email: string;
    role: string;
    jobTitle: string | null;
    phone: string | null;
    createdAt: Date;
  };
  plan: "free" | "pro" | "business";
  planName: string;
  grantedByOwner: boolean;
  canEditWorkspace: boolean;
  settings: {
    companyName: string;
    currency: string;
    taxRateBp: number;
    lowStockThreshold: number;
    address: string;
    phone: string;
    email: string;
    taxId: string;
    invoiceNote: string;
  };
  paymentCount: number;
}) {
  const router = useRouter();
  const toast = useToast();

  const [profile, setProfile] = useState({
    name: user.name,
    jobTitle: user.jobTitle ?? "",
    phone: user.phone ?? "",
  });
  const [passwords, setPasswords] = useState({ currentPassword: "", newPassword: "" });
  const [workspace, setWorkspace] = useState({
    companyName: settings.companyName,
    currency: settings.currency,
    taxRate: (settings.taxRateBp / 100).toFixed(2),
    lowStockThreshold: String(settings.lowStockThreshold),
    address: settings.address,
    phone: settings.phone,
    email: settings.email,
    taxId: settings.taxId,
    invoiceNote: settings.invoiceNote,
  });

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingWorkspace, setSavingWorkspace] = useState(false);

  async function saveProfile() {
    setSavingProfile(true);
    try {
      await api("/api/profile", { method: "PATCH", body: profile });
      toast.push({ title: "Profile updated", tone: "success" });
      router.refresh();
    } catch (error) {
      toast.push({ title: "Could not save", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword() {
    if (passwords.newPassword.length < 10) {
      toast.push({ title: "Password too short", description: "Use at least 10 characters.", tone: "error" });
      return;
    }
    setSavingPassword(true);
    try {
      await api("/api/profile", { method: "PATCH", body: passwords });
      setPasswords({ currentPassword: "", newPassword: "" });
      toast.push({ title: "Password changed", tone: "success" });
    } catch (error) {
      toast.push({ title: "Could not change password", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setSavingPassword(false);
    }
  }

  async function saveWorkspace() {
    setSavingWorkspace(true);
    try {
      await api("/api/settings", {
        method: "PATCH",
        body: {
          companyName: workspace.companyName,
          currency: workspace.currency,
          taxRateBp: Math.round((Number.parseFloat(workspace.taxRate) || 0) * 100),
          lowStockThreshold: Number(workspace.lowStockThreshold) || 0,
          address: workspace.address,
          phone: workspace.phone,
          email: workspace.email,
          taxId: workspace.taxId,
          invoiceNote: workspace.invoiceNote,
        },
      });
      toast.push({ title: "Workspace settings saved", tone: "success" });
      router.refresh();
    } catch (error) {
      toast.push({ title: "Could not save", description: error instanceof Error ? error.message : undefined, tone: "error" });
    } finally {
      setSavingWorkspace(false);
    }
  }

  return (
    <div className="space-y-6">
      <header>
        <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Configuration</p>
        <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Settings</h1>
        <p className="mt-1.5 text-sm text-slate-500">Your profile, workspace defaults and plan.</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <SectionHeader title="Your profile" description="Shown to teammates on sales and activity records." />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <Field label="Full name" className="sm:col-span-2">
              <input
                className={inputClass}
                value={profile.name}
                onChange={(e) => setProfile({ ...profile, name: e.target.value })}
              />
            </Field>
            <Field label="Job title">
              <input
                className={inputClass}
                value={profile.jobTitle}
                onChange={(e) => setProfile({ ...profile, jobTitle: e.target.value })}
                placeholder="Account Executive"
              />
            </Field>
            <Field label="Phone">
              <input
                className={inputClass}
                value={profile.phone}
                onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                placeholder="+1 415 555 0100"
              />
            </Field>
            <Field label="Email" className="sm:col-span-2" hint="Contact support to change">
              <input className={`${inputClass} bg-slate-50 text-slate-400`} value={user.email} readOnly />
            </Field>
          </div>
          <div className="mt-5 flex justify-end">
            <button type="button" className={btn.accent} onClick={() => void saveProfile()} disabled={savingProfile}>
              {savingProfile ? <Spinner /> : null}
              Save profile
            </button>
          </div>
        </Card>

        <Card>
          <SectionHeader title="Account" />
          <dl className="mt-4 space-y-3.5 text-sm">
            {[
              ["Role", titleize(user.role)],
              ["Member since", formatDate(user.createdAt)],
              ["Plan", planName],
              ["Access", grantedByOwner ? "Granted by owner" : plan === "free" ? "Self-serve free" : "Paid subscription"],
              ["Payments", `${paymentCount} recorded`],
            ].map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-3">
                <dt className="text-slate-500">{label}</dt>
                <dd className="text-right font-semibold text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold tracking-wider text-slate-500 uppercase">Modules unlocked</p>
              <Badge tone={PLANS[plan].modules.purchases ? "emerald" : "amber"}>
                {Object.values(PLANS[plan].modules).filter(Boolean).length}/5
              </Badge>
            </div>
            <ul className="mt-2.5 space-y-1.5">
              {[
                ["Purchase orders", PLANS[plan].modules.purchases],
                ["Stock adjustments", PLANS[plan].modules.stockAdjustments],
                ["Sales reports", PLANS[plan].modules.reports],
                ["Team management", PLANS[plan].modules.teamManagement],
                ["Data export", PLANS[plan].modules.dataExport],
              ].map(([label, enabled]) => (
                <li key={String(label)} className="flex items-center gap-2 text-xs">
                  <span
                    className={`flex size-4 items-center justify-center rounded-full text-[9px] font-bold ${
                      enabled ? "bg-emerald-100 text-emerald-700" : "bg-slate-200 text-slate-500"
                    }`}
                  >
                    {enabled ? "✓" : "—"}
                  </span>
                  <span className={enabled ? "text-slate-700" : "text-slate-400"}>{String(label)}</span>
                </li>
              ))}
            </ul>
          </div>
          <Link href="/dashboard/subscription" className={`${btn.outline} mt-4 w-full`}>
            Manage subscription
          </Link>
        </Card>
      </div>

      <Card>
        <SectionHeader
          title="Workspace defaults"
          description={
            canEditWorkspace
              ? "Tax rate applies to new sales and purchases. Currency changes how amounts are displayed across the workspace."
              : "Only admins can change workspace defaults."
          }
        />
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Company name">
            <input
              className={inputClass}
              value={workspace.companyName}
              disabled={!canEditWorkspace}
              onChange={(e) => setWorkspace({ ...workspace, companyName: e.target.value })}
            />
          </Field>
          <Field label="Currency">
            <select
              className={inputClass}
              value={workspace.currency}
              disabled={!canEditWorkspace}
              onChange={(e) => setWorkspace({ ...workspace, currency: e.target.value })}
            >
              {CURRENCIES.map((currency) => (
                <option key={currency} value={currency}>
                  {currency}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tax rate %" hint="Applied to new sales">
            <input
              className={inputClass}
              value={workspace.taxRate}
              disabled={!canEditWorkspace}
              onChange={(e) => setWorkspace({ ...workspace, taxRate: e.target.value })}
              inputMode="decimal"
            />
          </Field>
          <Field label="Low stock threshold">
            <input
              className={inputClass}
              value={workspace.lowStockThreshold}
              disabled={!canEditWorkspace}
              onChange={(e) => setWorkspace({ ...workspace, lowStockThreshold: e.target.value })}
              inputMode="numeric"
            />
          </Field>
        </div>
        <h3 className="mt-7 text-sm font-semibold text-slate-900">Company contact details</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Shown on your website, invoices and receipts. They start as the phone and email you signed up with — change them any time. Leave a field empty to hide it.
        </p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Business phone">
            <input
              className={inputClass}
              value={workspace.phone}
              disabled={!canEditWorkspace}
              onChange={(e) => setWorkspace({ ...workspace, phone: e.target.value })}
              placeholder="07XX XXX XXX"
            />
          </Field>
          <Field label="Business email">
            <input
              className={inputClass}
              type="email"
              value={workspace.email}
              disabled={!canEditWorkspace}
              onChange={(e) => setWorkspace({ ...workspace, email: e.target.value })}
              placeholder="sales@yourcompany.com"
            />
          </Field>
          <Field label="Tax ID (TIN / VAT no.)">
            <input
              className={inputClass}
              value={workspace.taxId}
              disabled={!canEditWorkspace}
              onChange={(e) => setWorkspace({ ...workspace, taxId: e.target.value })}
              placeholder="e.g. 101234567"
            />
          </Field>
          <Field label="Address">
            <textarea
              className={`${inputClass} min-h-[42px]`}
              rows={2}
              value={workspace.address}
              disabled={!canEditWorkspace}
              onChange={(e) => setWorkspace({ ...workspace, address: e.target.value })}
              placeholder={"KN 4 Ave, Kigali\nRwanda"}
            />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Invoice footer" hint="Payment details, return policy or a thank-you note">
              <textarea
                className={inputClass}
                rows={3}
                value={workspace.invoiceNote}
                disabled={!canEditWorkspace}
                onChange={(e) => setWorkspace({ ...workspace, invoiceNote: e.target.value })}
                placeholder={"Pay by MoMo: *182*8*1*123456#\nThank you for your business!"}
              />
            </Field>
          </div>
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            className={btn.accent}
            onClick={() => void saveWorkspace()}
            disabled={savingWorkspace || !canEditWorkspace}
          >
            {savingWorkspace ? <Spinner /> : null}
            Save workspace
          </button>
        </div>
      </Card>

      <Card>
        <SectionHeader title="Security" description="Change your password. You'll stay signed in on this device." />
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <Field label="Current password">
            <input
              className={inputClass}
              type="password"
              value={passwords.currentPassword}
              onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
              autoComplete="current-password"
            />
          </Field>
          <Field label="New password" hint="At least 10 characters — a few unrelated words works well">
            <input
              className={inputClass}
              type="password"
              value={passwords.newPassword}
              onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
              autoComplete="new-password"
            />
          </Field>
        </div>
        <div className="mt-5 flex justify-end">
          <button
            type="button"
            className={btn.accent}
            onClick={() => void savePassword()}
            disabled={savingPassword || !passwords.currentPassword || !passwords.newPassword}
          >
            {savingPassword ? <Spinner /> : null}
            Update password
          </button>
        </div>
      </Card>
    </div>
  );
}
