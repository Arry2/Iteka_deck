"use client";

import { useState } from "react";
import { formatDate, formatMoney, titleize } from "@/lib/format";
import { api } from "@/lib/client";
import {
  Badge,
  btn,
  Card,
  EmptyState,
  SectionHeader,
  Spinner,
  useToast,
} from "@/components/ui";
import {
  DeleteOrgDialog,
  DeleteUserDialog,
  DiscountDialog,
  GiftDialog,
  PricesCard,
  MomoUssdCard,
  PlanPaymentsCard,
  type PlatformSettings,
} from "./owner-tools";

type Org = {
  id: number;
  name: string;
  slug: string;
  plan: string;
  status: string;
  currency: string;
  customers: number;
  products: number;
  sales: number;
  purchases: number;
  members: number;
  revenueCents: number;
  grantedByOwner: boolean;
  giftEndsAt: Date | string | null;
  discountPercent: number;
  discountEndsAt: Date | string | null;
  discountNote: string | null;
};

type PlatformUser = {
  id: number;
  name: string;
  email: string;
  role: string;
  isBlocked: boolean;
  verified: boolean;
  twoFactor: boolean;
  createdAt: Date;
  organisations: string[];
};

export function AdminClient({
  initialOrgs,
  initialUsers,
  currentUserId,
  totals,
  mailerMode,
  warnings,
  platform,
  ai,
}: {
  initialOrgs: Org[];
  initialUsers: PlatformUser[];
  currentUserId: number;
  totals: { orgs: number; revenueCents: number };
  mailerMode: "smtp" | "capture";
  warnings: string[];
  platform: PlatformSettings;
  ai: AiUsage;
}) {
  const toast = useToast();
  const [orgs, setOrgs] = useState(initialOrgs);
  const [people, setPeople] = useState(initialUsers);
  const [userQuery, setUserQuery] = useState("");
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [dialog, setDialog] = useState<
    | { kind: "gift" | "discount" | "deleteOrg"; org: Org }
    | { kind: "deleteUser"; person: PlatformUser }
    | null
  >(null);
  const patchOrg = (id: number, patch: Partial<Org>) =>
    setOrgs((prev) => prev.map((o) => (o.id === id ? { ...o, ...patch } : o)));

  const visiblePeople = people.filter((p) => {
    const q = userQuery.trim().toLowerCase();
    return (
      !q ||
      [p.name, p.email, ...p.organisations].some((v) =>
        v.toLowerCase().includes(q),
      )
    );
  });

  async function toggleBlock(person: PlatformUser) {
    setBusyUserId(person.id);
    try {
      await api("/api/admin/users", {
        method: "PATCH",
        body: { userId: person.id, isBlocked: !person.isBlocked },
      });
      setPeople((prev) =>
        prev.map((p) =>
          p.id === person.id ? { ...p, isBlocked: !p.isBlocked } : p,
        ),
      );
      toast.push({
        title: person.isBlocked
          ? `${person.name} unbanned`
          : `${person.name} banned and signed out`,
        tone: "success",
      });
    } catch (error) {
      toast.push({
        title: "Action failed",
        description: error instanceof Error ? error.message : undefined,
        tone: "error",
      });
    } finally {
      setBusyUserId(null);
    }
  }
  const [busyId, setBusyId] = useState<number | null>(null);
  const [backup, setBackup] = useState<{
    name: string;
    counts: Record<string, number>;
  } | null>(null);
  const [testing, setTesting] = useState(false);

  async function act(
    org: Org,
    action: "suspend" | "activate" | "setPlan",
    plan?: string,
  ) {
    setBusyId(org.id);
    const snapshot = orgs;
    setOrgs((prev) =>
      prev.map((o) =>
        o.id === org.id
          ? {
              ...o,
              status:
                action === "suspend"
                  ? "suspended"
                  : action === "activate"
                    ? "active"
                    : o.status,
              plan: action === "setPlan" ? (plan as string) : o.plan,
              ...(action === "setPlan"
                ? { giftEndsAt: null, grantedByOwner: plan !== "free" }
                : {}),
            }
          : o,
      ),
    );
    try {
      await api("/api/admin/platform", {
        method: "PATCH",
        body: { organizationId: org.id, action, plan },
      });
      toast.push({
        title:
          action === "setPlan"
            ? `${org.name} is now on ${titleize(plan ?? "free")}`
            : action === "suspend"
              ? `${org.name} suspended`
              : `${org.name} reactivated`,
        tone: "success",
      });
    } catch {
      setOrgs(snapshot);
      toast.push({ title: "Action failed", tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  async function exportBackup(org: Org) {
    setBusyId(org.id);
    try {
      const result = await api<{
        organization: { name: string; slug: string };
        counts: Record<string, number>;
      }>("/api/admin/platform", {
        method: "POST",
        body: { organizationId: org.id },
      });
      const blob = new Blob([JSON.stringify(result, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `itekadeck-backup-${result.organization.slug}-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setBackup({ name: result.organization.name, counts: result.counts });
      toast.push({
        title: "Backup ready",
        description: `${result.counts.sales} sales, ${result.counts.products} products exported for ${org.name}.`,
        tone: "success",
      });
    } catch {
      toast.push({ title: "Backup failed", tone: "error" });
    } finally {
      setBusyId(null);
    }
  }

  async function testEmail() {
    setTesting(true);
    try {
      const result = await api<{ status: string; mode: string }>(
        "/api/email/test",
        { method: "POST" },
      );
      toast.push({
        title:
          result.status === "sent"
            ? "Test email sent"
            : result.status === "captured"
              ? "Captured in the outbox"
              : "Email failed",
        description:
          result.mode !== "capture"
            ? "Check the inbox of your signed-in address."
            : "SMTP is not configured, so it was stored in Payouts → Email outbox.",
        tone: result.status === "failed" ? "error" : "success",
      });
    } catch {
      toast.push({ title: "Could not send test email", tone: "error" });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">
            Admin console
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {totals.orgs} organisations · {formatMoney(totals.revenueCents)}{" "}
            lifetime revenue
          </p>
        </div>
        <button
          type="button"
          className={btn.outline}
          onClick={() => void testEmail()}
          disabled={testing}
        >
          {testing ? <Spinner /> : null}
          Send test email
        </button>
      </header>

      {warnings.length > 0 ? (
        <Card className="border-rose-200 bg-rose-50/70">
          <SectionHeader
            title="Security checklist"
            description="Fix these before inviting real customers."
          />
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-rose-800">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <PricesCard initial={platform} />
      <MomoUssdCard initial={platform} />
      <PlanPaymentsCard />

      <AiUsageCard ai={ai} />

      <Card>
        <SectionHeader
          title="Email delivery"
          description="Used for verification links, receipts and payout notifications."
          action={
            <Badge tone={mailerMode === "smtp" ? "emerald" : "amber"}>
              {mailerMode === "smtp" ? "SMTP live" : "Capture mode"}
            </Badge>
          }
        />
        <p className="mt-3 text-sm leading-relaxed text-slate-500">
          {mailerMode === "smtp" ? (
            <>
              SMTP is configured and delivering mail. Use “Send test email” to
              confirm the address works.
            </>
          ) : (
            <>
              No SMTP credentials, so emails are stored in the database instead
              of being sent. Set{" "}
              <span className="tabular-nums text-xs">SMTP_HOST</span>,{" "}
              <span className="tabular-nums text-xs">SMTP_USER</span> and{" "}
              <span className="tabular-nums text-xs">SMTP_PASSWORD</span> to
              deliver them for real — for example Gmail (
              <span className="tabular-nums text-xs">smtp.gmail.com:587</span> with
              an app password), Brevo, Resin, or your host&apos;s mail server.
            </>
          )}
        </p>
      </Card>

      {backup ? (
        <Card className="border-emerald-200 bg-emerald-50/50">
          <SectionHeader
            title={`Backup of ${backup.name}`}
            description="Downloaded as a JSON file — keep it somewhere safe."
          />
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {Object.entries(backup.counts).map(([key, value]) => (
              <div
                key={key}
                className="rounded-lg border border-emerald-200 bg-white p-3"
              >
                <p className="text-xs font-medium text-emerald-700">
                  {key.replace(/([A-Z])/g, " $1")}
                </p>
                <p className="mt-1 text-lg font-semibold text-slate-900">{value}</p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card padded={false}>
        <div className="px-5 py-4">
          <SectionHeader
            title="Organisations"
            description="Each tenant's data is fully isolated. Suspend a tenant to block all its members."
          />
        </div>
        {orgs.length === 0 ? (
          <EmptyState
            icon="🏢"
            title="No organisations yet"
            description="Signups create their own organisation."
          />
        ) : (
          <div className="overflow-x-auto border-t border-slate-100">
            <table className="w-full min-w-[1000px] text-left text-sm">
              <thead>
                <tr className="bg-slate-50/60 text-xs font-medium text-slate-500">
                  <th className="px-5 py-3">Organisation</th>
                  <th className="px-3 py-3">Plan</th>
                  <th className="px-3 py-3 text-right">Members</th>
                  <th className="px-3 py-3 text-right">Products</th>
                  <th className="px-3 py-3 text-right">Customers</th>
                  <th className="px-3 py-3 text-right">Sales</th>
                  <th className="px-3 py-3 text-right">Revenue</th>
                  <th className="px-5 py-3 text-right">Support actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {orgs.map((org) => (
                  <tr
                    key={org.id}
                    className={`transition hover:bg-slate-50/80 ${busyId === org.id ? "opacity-60" : ""}`}
                  >
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500 text-xs font-semibold text-white">
                          {org.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900">
                            {org.name}
                          </p>
                          <p className="truncate tabular-nums text-[11px] text-slate-400">
                            {org.slug}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3.5">
                      <select
                        className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700"
                        value={org.plan}
                        disabled={busyId === org.id}
                        onChange={(e) =>
                          void act(org, "setPlan", e.target.value)
                        }
                      >
                        {["free", "pro", "business"].map((plan) => (
                          <option key={plan} value={plan}>
                            {plan === "free" ? "Starter" : titleize(plan)}
                          </option>
                        ))}
                      </select>
                      {org.giftEndsAt ? (
                        <p className="mt-1 text-[11px] font-semibold text-violet-700">gift until {formatDate(org.giftEndsAt)}
                        </p>
                      ) : null}
                      {org.discountPercent ? (
                        <p className="mt-1 text-[11px] font-semibold text-emerald-700">
                          {org.discountPercent}% off
                          {org.discountEndsAt
                            ? ` until ${formatDate(org.discountEndsAt)}`
                            : ""}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-xs text-slate-600">
                      {org.members}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-xs text-slate-600">
                      {org.products}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-xs text-slate-600">
                      {org.customers}
                    </td>
                    <td className="px-3 py-3.5 text-right tabular-nums text-xs text-slate-600">
                      {org.sales}
                    </td>
                    <td className="px-3 py-3.5 text-right font-semibold text-slate-900">
                      {formatMoney(org.revenueCents)}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="ml-auto flex max-w-[250px] flex-wrap justify-end gap-1">
                        {org.plan === "free" || org.giftEndsAt ? (
                          <button
                            type="button"
                            className={`${btn.tiny} text-violet-700`}
                            onClick={() => setDialog({ kind: "gift", org })}
                            disabled={busyId === org.id}
                          >Gift
                          </button>
                        ) : null}
                        {org.giftEndsAt ? (
                          <button
                            type="button"
                            className={btn.tiny}
                            disabled={busyId === org.id}
                            onClick={async () => {
                              setBusyId(org.id);
                              try {
                                await api("/api/admin/platform", {
                                  method: "PATCH",
                                  body: {
                                    organizationId: org.id,
                                    action: "endGift",
                                  },
                                });
                                patchOrg(org.id, {
                                  plan: "free",
                                  giftEndsAt: null,
                                  grantedByOwner: false,
                                });
                                toast.push({
                                  title: `${org.name} is back on Starter`,
                                  tone: "success",
                                });
                              } catch (error) {
                                toast.push({
                                  title: "Action failed",
                                  description:
                                    error instanceof Error
                                      ? error.message
                                      : undefined,
                                  tone: "error",
                                });
                              } finally {
                                setBusyId(null);
                              }
                            }}
                          >
                            End gift
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className={`${btn.tiny} text-emerald-700`}
                          onClick={() => setDialog({ kind: "discount", org })}
                          disabled={busyId === org.id}
                        >
                          % Discount
                        </button>
                        <button
                          type="button"
                          className={btn.tiny}
                          onClick={() => void exportBackup(org)}
                          disabled={busyId === org.id}
                        >
                          Backup
                        </button>
                        <button
                          type="button"
                          className={
                            org.status === "suspended"
                              ? "rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                              : "rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-200"
                          }
                          disabled={busyId === org.id}
                          onClick={() =>
                            void act(
                              org,
                              org.status === "suspended"
                                ? "activate"
                                : "suspend",
                            )
                          }
                        >
                          {org.status === "suspended"
                            ? "Reactivate"
                            : "Suspend"}
                        </button>
                        <button
                          type="button"
                          className={btn.tinyDanger}
                          onClick={() => setDialog({ kind: "deleteOrg", org })}
                          disabled={busyId === org.id}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <SectionHeader
            title="Accounts"
            description="Every person on the platform and the organisations they belong to."
          />
          <input
            className="w-full max-w-xs rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
            placeholder="Search people or organisations…"
            value={userQuery}
            onChange={(e) => setUserQuery(e.target.value)}
            aria-label="Search accounts"
          />
        </div>
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead>
              <tr className="bg-slate-50/60 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Person</th>
                <th className="px-3 py-3">Organisations</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Joined</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visiblePeople.map((person) => (
                <tr
                  key={person.id}
                  className={busyUserId === person.id ? "opacity-60" : ""}
                >
                  <td className="px-5 py-3">
                    <p className="font-semibold text-slate-900">
                      {person.name}
                      {person.role === "owner" ? (
                        <Badge tone="violet" className="ml-2">
                          Platform owner
                        </Badge>
                      ) : null}
                    </p>
                    <p className="text-xs text-slate-400">{person.email}</p>
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-600">
                    {person.organisations.length
                      ? person.organisations.join(", ")
                      : "—"}
                  </td>
                  <td className="px-3 py-3">
                    {person.isBlocked ? (
                      <Badge tone="rose">Banned</Badge>
                    ) : person.verified ? (
                      <Badge tone="emerald">Active</Badge>
                    ) : (
                      <Badge tone="amber">Unverified</Badge>
                    )}
                    {person.twoFactor ? (
                      <Badge tone="indigo" className="ml-1.5">
                        2FA
                      </Badge>
                    ) : null}
                  </td>
                  <td className="px-3 py-3 text-xs text-slate-500">
                    {formatDate(person.createdAt)}
                  </td>
                  <td className="px-5 py-3 text-right">
                    {person.id !== currentUserId && person.role !== "owner" ? (
                      <span className="inline-flex gap-1 whitespace-nowrap">
                        <button
                          type="button"
                          className={
                            person.isBlocked ? btn.tiny : btn.tinyDanger
                          }
                          disabled={busyUserId === person.id}
                          onClick={() => void toggleBlock(person)}
                        >
                          {person.isBlocked ? "Unban" : "Ban"}
                        </button>
                        <button
                          type="button"
                          className={btn.tinyDanger}
                          disabled={busyUserId === person.id}
                          onClick={() =>
                            setDialog({ kind: "deleteUser", person })
                          }
                        >
                          Delete
                        </button>
                      </span>
                    ) : person.id === currentUserId ? (
                      <span className="text-[11px] text-slate-400">You</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card>
        <SectionHeader
          title="What the platform owner can do"
          description="Tenant owners never have these powers over each other."
        />
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[
            [
              "Set prices",
              "Raise or lower Pro and Business prices. New payments use the new price.",
            ],
            [
              "Gifts & discounts",
              "Gift Pro or Business for a few months to a Starter company, or give a company a % off.",
            ],
            [
              "Change any company's plan",
              "Grant Pro or Business without a payment, or drop them to Starter.",
            ],
            [
              "Suspend or delete a company",
              "Suspend blocks the whole company; Delete removes it with all its data.",
            ],
            [
              "Ban or delete an account",
              "Ban signs the person out and blocks sign-in; Delete removes the account for good.",
            ],
            [
              "Export a company's data",
              "Full JSON backup of customers, products, sales, purchases and stock.",
            ],
          ].map(([title, body]) => (
            <div
              key={title}
              className="rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <p className="text-sm font-semibold text-slate-900">{title}</p>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                {body}
              </p>
            </div>
          ))}
        </div>
      </Card>
      {dialog?.kind === "gift" ? (
        <GiftDialog
          org={dialog.org}
          onClose={() => setDialog(null)}
          onDone={(plan, endsAt) => {
            patchOrg(dialog.org.id, {
              plan,
              giftEndsAt: endsAt,
              grantedByOwner: true,
            });
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === "discount" ? (
        <DiscountDialog
          org={dialog.org}
          onClose={() => setDialog(null)}
          onDone={(percent, endsAt, note) => {
            patchOrg(dialog.org.id, {
              discountPercent: percent,
              discountEndsAt: endsAt,
              discountNote: note,
            });
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === "deleteOrg" ? (
        <DeleteOrgDialog
          org={dialog.org}
          onClose={() => setDialog(null)}
          onDone={() => {
            setOrgs((prev) => prev.filter((o) => o.id !== dialog.org.id));
            setPeople((prev) =>
              prev.map((p) => ({
                ...p,
                organisations: p.organisations.filter(
                  (n) => !n.startsWith(`${dialog.org.name} (`),
                ),
              })),
            );
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === "deleteUser" ? (
        <DeleteUserDialog
          person={dialog.person}
          onClose={() => setDialog(null)}
          onDone={() => {
            setPeople((prev) => prev.filter((p) => p.id !== dialog.person.id));
            setDialog(null);
            // Companies may have been deleted or handed over with the account.
            window.location.reload();
          }}
        />
      ) : null}
    </div>
  );
}

type AiUsage = {
  enabled: boolean;
  provider: "anthropic" | "groq" | "fake" | null;
  model: string;
  uses: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number | null;
  topCompanies: { name: string; uses: number }[];
};

/** AI use this month across all companies, with the estimated bill from Anthropic. */
function AiUsageCard({ ai }: { ai: AiUsage }) {
  return (
    <Card>
      <SectionHeader
        title="AI features"
        description="Assistant, receipt checks, description writer and website chat. Pro and Business companies only, with a monthly allowance."
        action={<Badge tone={ai.enabled ? "emerald" : "amber"}>{ai.enabled ? `On · ${ai.provider === "groq" ? "Groq" : ai.provider === "anthropic" ? "Claude" : "Test"} · ${ai.model}` : "Off"}</Badge>}
      />
      {!ai.enabled ? (
        <p className="mt-3 text-sm text-slate-600">
          To switch AI on, add <code className="rounded bg-slate-100 px-1">GROQ_API_KEY</code> (free plan) or <code className="rounded bg-slate-100 px-1">ANTHROPIC_API_KEY</code> in Vercel → Settings → Environment Variables and redeploy (see DEPLOY-VERCEL.md, “AI features”).
        </p>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl bg-white/60 p-3 ring-1 ring-slate-200">
            <p className="text-xs font-medium text-slate-500">Answers this month</p>
            <p className="mt-1 text-xl font-semibold text-slate-900">{ai.uses.toLocaleString("en-US")}</p>
          </div>
          <div className="rounded-xl bg-white/60 p-3 ring-1 ring-slate-200">
            <p className="text-xs font-medium text-slate-500">Estimated cost</p>
            <p className="mt-1 text-xl font-semibold text-slate-900">{ai.provider === "groq" ? "Free plan" : ai.estimatedUsd !== null ? `$${ai.estimatedUsd.toFixed(2)}` : "—"}</p>
            <p className="text-[11px] text-slate-500">
              {(ai.inputTokens + ai.outputTokens).toLocaleString("en-US")} tokens.{" "}
              {ai.provider === "groq" ? "Groq's free plan has daily limits; see console.groq.com → Limits." : "Your AI bill is the exact figure."}
            </p>
          </div>
          <div className="rounded-xl bg-white/60 p-3 ring-1 ring-slate-200">
            <p className="text-xs font-medium text-slate-500">Most use</p>
            {ai.topCompanies.length ? (
              <ul className="mt-1 space-y-0.5 text-sm">
                {ai.topCompanies.map((c) => (
                  <li key={c.name} className="flex justify-between gap-2">
                    <span className="truncate text-slate-700">{c.name}</span>
                    <span className="font-semibold text-slate-900">{c.uses}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-slate-500">No use yet this month.</p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
