"use client";

import { PaymentProofForm } from "../payment-proof-form";
import { PoweredBy } from "@/components/support";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { Storefront } from "@/lib/shop";
import { formatDate, formatDateTime, formatMoney, titleize } from "@/lib/format";
import { Field, inputClass, Modal, Spinner, useToast } from "@/components/ui";
import { noticeIcon, timeAgo } from "@/components/notification-bell";
import { LiquidBackground } from "@/components/liquid";
import { brandStyle, initialsOf, StoreHeader, type Shopper } from "../store-chrome";

type Proof = { id: number; amountCents: number; status: "pending" | "approved" | "rejected"; reviewNote: string | null; createdAt: string } | null;
type Money = { paidCents: number; balanceCents: number; proof: Proof };
type Order = Money & { id: number; reference: string; status: string; totalCents: number; discountCents: number; soldAt: string; deliveryAddress: string | null; items: { name: string; quantity: number }[]; invoiceId: number | null; canConfirm: boolean };
type Hire = Money & { id: number; reference: string; status: string; paymentStatus: string; startAt: string; endAt: string; days: number; totalCents: number; withDriver: boolean; vehicleName: string; invoiceId: number | null; canConfirm: boolean };
type InvoiceLine = { name: string; quantity: number; unitCents: number; totalCents: number };
type Invoice = {
  id: number;
  docId: string;
  number: string;
  reference: string;
  sourceType: "sale" | "booking";
  lines: InvoiceLine[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  totalCents: number;
  status: "issued" | "refund_requested" | "refunded";
  issuedAt: string;
  refundReason: string | null;
  refundedAt: string | null;
  refundedCents: number;
  refundNote: string | null;
};
type Notice = { id: number; kind: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string };
type Account = { customer: Shopper | null; orders?: Order[]; bookings?: Hire[]; invoices?: Invoice[]; notifications?: Notice[]; unread?: number };
type Tab = "orders" | "bookings" | "invoices" | "notifications" | "profile";
const TABS: Tab[] = ["orders", "bookings", "invoices", "notifications", "profile"];

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-amber-100 text-amber-800",
  request: "bg-amber-100 text-amber-800",
  confirmed: "bg-sky-100 text-sky-800",
  active: "bg-indigo-100 text-indigo-800",
  completed: "bg-emerald-100 text-emerald-800",
  paid: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-slate-200 text-slate-600",
  refunded: "bg-slate-200 text-slate-600",
  delivered: "bg-emerald-100 text-emerald-800",
  issued: "bg-emerald-100 text-emerald-800",
  refund_requested: "bg-amber-100 text-amber-800",
  declined: "bg-rose-100 text-rose-700",
  part_paid: "bg-amber-100 text-amber-800",
};
const STATUS_TEXT: Record<string, string> = { part_paid: "Part-paid", pending: "Received — we'll call you", request: "Requested — we'll call you", active: "On hire", refund_requested: "Refund requested", declined: "Refunded · declined" };

function StatusPill({ status }: { status: string }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${STATUS_STYLE[status] ?? "bg-slate-100 text-slate-700"}`}>{STATUS_TEXT[status] ?? titleize(status)}</span>;
}

async function post(slug: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/shop/${slug}/account`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Something went wrong.");
  return data;
}

export function AccountClient({ shop, resetToken, verifyToken, initialTab }: { shop: Storefront; resetToken: string | null; verifyToken: string | null; initialTab: string | null }) {
  const slug = shop.org.slug;
  const toast = useToast();
  const [account, setAccount] = useState<Account | null>(null);
  const [verifyState, setVerifyState] = useState<"idle" | "done" | "failed">("idle");
  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/shop/${slug}/account`, { cache: "no-store" });
      setAccount(await res.json());
    } catch {
      setAccount({ customer: null });
    }
  }, [slug]);
  useEffect(() => {
    let alive = true;
    (async () => {
      if (verifyToken) {
        try {
          await post(slug, { action: "verify", token: verifyToken });
          if (alive) setVerifyState("done");
        } catch (e) {
          if (alive) {
            setVerifyState("failed");
            toast.push({ title: e instanceof Error ? e.message : "That link didn't work.", tone: "error" });
          }
        }
        window.history.replaceState(null, "", `/shop/${slug}/account`);
      }
      if (alive) await load();
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load, verifyToken, slug]);

  const me = account?.customer ?? null;
  const tab = TABS.includes(initialTab as Tab) ? (initialTab as Tab) : null;

  return (
    <div className="min-h-screen" style={brandStyle(shop)}>
      <LiquidBackground />
      <StoreHeader shop={shop} shopper={me ? { ...me, unread: account?.unread } : me} nav={<Link href={`/shop/${slug}`} className="rounded-lg px-3 py-1.5 transition hover:bg-white/70 hover:text-slate-900">← Back to {shop.shopEnabled ? "shop" : "vehicles"}</Link>} />
      <main className="page-enter mx-auto max-w-5xl px-4 py-10 sm:px-6">
        {verifyState === "done" ? (
          <div className="success-pop mb-6 flex items-center gap-3 rounded-2xl bg-emerald-50 p-4 text-sm font-medium text-emerald-800 ring-1 ring-emerald-200">
            <span className="flex size-8 items-center justify-center rounded-full bg-emerald-500 text-white">✓</span>
            Your email is confirmed. Invoices and reminders will reach you there{me ? "" : " — sign in to see your account"}.
          </div>
        ) : null}
        {account === null ? (
          <div className="flex justify-center py-24"><Spinner className="size-6" /></div>
        ) : me ? (
          <Dashboard shop={shop} account={account} me={me} reload={load} initialTab={tab} onSignedOut={() => setAccount({ customer: null })} />
        ) : (
          <SignIn shop={shop} resetToken={resetToken} onSignedIn={load} />
        )}
        <p className="mt-12 text-center text-xs text-slate-400">
          <PoweredBy className="text-slate-500" />
        </p>
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SignIn({ shop, resetToken, onSignedIn }: { shop: Storefront; resetToken: string | null; onSignedIn: () => void }) {
  const slug = shop.org.slug;
  const [tab, setTab] = useState<"login" | "register" | "forgot" | "reset">(resetToken ? "reset" : "login");
  const [form, setForm] = useState({ name: "", email: "", phone: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (tab === "login") await post(slug, { action: "login", email: form.email, password: form.password });
      else if (tab === "register") await post(slug, { action: "register", ...form });
      else if (tab === "reset") {
        await post(slug, { action: "reset", token: resetToken, password: form.password });
        window.history.replaceState(null, "", `/shop/${slug}/account`);
      } else {
        await post(slug, { action: "forgot", email: form.email });
        setNotice("If that email has an account here, a reset link is on its way. It works for one hour.");
        return;
      }
      onSignedIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const title = { login: "Welcome back", register: "Create your account", forgot: "Reset your password", reset: "Choose a new password" }[tab];
  return (
    <div className="grid items-center gap-10 md:grid-cols-[1fr_420px]">
      <div data-reveal className="hidden md:block">
        <p className="brand-text text-xs font-bold tracking-widest uppercase">{shop.org.name}</p>
        <h1 className="mt-2 text-4xl leading-tight font-black tracking-tight text-slate-900">
          Your orders and bookings, <span className="brand-gradient-text">in one place.</span>
        </h1>
        <ul className="stagger mt-6 space-y-3 text-sm text-slate-600">
          {[
            shop.shopEnabled ? "Track every order from received to delivered" : null,
            shop.rentalsEnabled ? "See your vehicle bookings and cancel a request" : null,
            "Check out faster — your details are filled in for you",
            `Your account is only for ${shop.org.name} — it's separate from other shops on Itekadeck`,
          ]
            .filter(Boolean)
            .map((t) => (
              <li key={t} className="flex items-start gap-3">
                <span className="brand-soft mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-black">✓</span>
                {t}
              </li>
            ))}
        </ul>
      </div>
      <div data-reveal className="glass glass-strong rounded-3xl p-6 sm:p-8">
        {tab === "login" || tab === "register" ? (
          <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-900/5 p-1">
            {(["login", "register"] as const).map((t) => (
              <button key={t} type="button" onClick={() => { setTab(t); setError(null); }} className={`press rounded-lg py-2 text-sm font-semibold transition ${tab === t ? "bg-white text-slate-900 shadow" : "text-slate-500"}`}>
                {t === "login" ? "Sign in" : "Create account"}
              </button>
            ))}
          </div>
        ) : null}
        <h2 className="text-xl font-black tracking-tight text-slate-900">{title}</h2>
        <form onSubmit={submit} className="mt-5 space-y-4">
          {tab === "register" ? (
            <>
              <Field label="Full name"><input required className={inputClass} value={form.name} onChange={set("name")} autoComplete="name" /></Field>
              <Field label="Phone" hint="optional"><input type="tel" className={inputClass} value={form.phone} onChange={set("phone")} autoComplete="tel" placeholder="+250 7…" /></Field>
            </>
          ) : null}
          {tab !== "reset" ? (
            <Field label="Email"><input required type="email" className={inputClass} value={form.email} onChange={set("email")} autoComplete="email" /></Field>
          ) : null}
          {tab !== "forgot" ? (
            <Field label={tab === "reset" ? "New password" : "Password"} hint={tab === "login" ? undefined : "at least 10 characters"}>
              <input required type="password" minLength={tab === "login" ? 1 : 10} className={inputClass} value={form.password} onChange={set("password")} autoComplete={tab === "login" ? "current-password" : "new-password"} />
            </Field>
          ) : null}
          {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p> : null}
          {notice ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700">{notice}</p> : null}
          <button type="submit" disabled={busy} className="brand-btn w-full py-3 text-base">
            {busy ? <Spinner /> : null}
            {{ login: "Sign in", register: "Create account", forgot: "Send reset link", reset: "Save password" }[tab]}
          </button>
        </form>
        <div className="mt-4 text-center text-sm">
          {tab === "login" ? (
            <button type="button" className="brand-text font-semibold" onClick={() => { setTab("forgot"); setError(null); }}>Forgot your password?</button>
          ) : tab === "forgot" || tab === "reset" ? (
            <button type="button" className="brand-text font-semibold" onClick={() => { setTab("login"); setError(null); setNotice(null); }}>Back to sign in</button>
          ) : (
            <p className="text-xs text-slate-500">Orders and bookings you place while signed in show up here.</p>
          )}
        </div>
        <p className="mt-3 text-center text-xs text-slate-500">
          Ordered without an account?{" "}
          <Link href={`/shop/${shop.org.slug}/track`} className="brand-text font-semibold underline">Track it here</Link>
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */

function Dashboard({ shop, account, me, reload, initialTab, onSignedOut }: { shop: Storefront; account: Account; me: Shopper; reload: () => Promise<void>; initialTab: Tab | null; onSignedOut: () => void }) {
  const slug = shop.org.slug;
  const money = (c: number) => formatMoney(c, shop.org.currency);
  const toast = useToast();
  const orders = account.orders ?? [];
  const hires = account.bookings ?? [];
  const bills = account.invoices ?? [];
  const notes = account.notifications ?? [];
  const unread = account.unread ?? 0;
  const [tab, setTab] = useState<Tab>(initialTab ?? (shop.shopEnabled || !shop.rentalsEnabled ? "orders" : "bookings"));
  const [busy, setBusy] = useState<string | null>(null);
  const [refundFor, setRefundFor] = useState<Invoice | null>(null);
  const [resent, setResent] = useState(false);
  const [payFor, setPayFor] = useState<{ kind: "order" | "booking"; reference: string; balanceCents: number } | null>(null);

  async function run(key: string, body: Record<string, unknown>, success: string) {
    if (busy) return;
    setBusy(key);
    try {
      await post(slug, body);
      toast.push({ title: success, tone: "success" });
      await reload();
    } catch (e) {
      toast.push({ title: e instanceof Error ? e.message : "Something went wrong.", tone: "error" });
    } finally {
      setBusy(null);
    }
  }
  async function logout() {
    await post(slug, { action: "logout" }).catch(() => undefined);
    onSignedOut();
  }
  function openTab(t: Tab) {
    setTab(t);
    if (t === "notifications" && unread) void post(slug, { action: "read_notifications" }).then(reload).catch(() => undefined);
  }
  const toConfirm = orders.filter((o) => o.canConfirm).length + hires.filter((b) => b.canConfirm).length;

  const tabs = [
    shop.shopEnabled || orders.length ? (["orders", `Orders (${orders.length})`] as const) : null,
    shop.rentalsEnabled || hires.length ? (["bookings", `Bookings (${hires.length})`] as const) : null,
    ["invoices", `Invoices (${bills.length})`] as const,
    ["notifications", unread ? `Notifications · ${unread} new` : "Notifications"] as const,
    ["profile", "Profile"] as const,
  ].filter(Boolean) as ReadonlyArray<readonly [Tab, string]>;

  return (
    <div>
      <div data-reveal className="glass flex flex-wrap items-center gap-4 rounded-3xl p-5 sm:p-6">
        <span className="brand-btn pointer-events-none size-14 justify-center rounded-2xl !p-0 text-lg">{initialsOf(me.name)}</span>
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-black tracking-tight text-slate-900">Hi, {me.name.split(" ")[0]}</h1>
          <p className="truncate text-sm text-slate-500">
            {me.email} {me.emailVerified ? <span className="font-semibold text-emerald-600">· confirmed ✓</span> : null} · customer of {shop.org.name}
          </p>
        </div>
        <Link href={`/shop/${slug}`} className="brand-btn">{shop.shopEnabled ? "Continue shopping" : "Book a vehicle"}</Link>
        <button type="button" onClick={logout} className="press rounded-lg bg-white/70 px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-white">Sign out</button>
      </div>

      {!me.emailVerified ? (
        <div data-reveal className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-50/90 p-4 text-sm text-amber-900 ring-1 ring-amber-200">
          <span className="text-xl">✉️</span>
          <p className="min-w-0 flex-1">
            <strong>Confirm your email</strong> — we sent a link to {me.email}. Confirming lets {shop.org.name} email your invoices and pick-up/return reminders, and links any earlier guest orders to this account.
          </p>
          <button
            type="button"
            disabled={resent || busy === "resend"}
            onClick={async () => {
              await run("resend", { action: "resend_verification" }, "Confirmation email sent");
              setResent(true);
            }}
            className="press rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 ring-1 ring-amber-300 disabled:opacity-60"
          >
            {resent ? "Sent ✓" : "Resend link"}
          </button>
        </div>
      ) : null}

      {toConfirm ? (
        <button type="button" onClick={() => openTab(orders.some((o) => o.canConfirm) ? "orders" : "bookings")} data-reveal className="brand-soft mt-4 flex w-full items-center gap-3 rounded-2xl p-4 text-left text-sm text-slate-800">
          <span className="text-xl">🧾</span>
          <span className="flex-1"><strong>{toConfirm} finished {toConfirm === 1 ? "service" : "services"}</strong> waiting for your confirmation — confirm to receive your invoice.</span>
          <span className="brand-text font-semibold">Review →</span>
        </button>
      ) : null}

      <div className="mt-6 flex gap-1 overflow-x-auto">
        {tabs.map(([key, label]) => (
          <button key={key} type="button" onClick={() => openTab(key)} className={`press rounded-full px-4 py-2 text-sm font-semibold whitespace-nowrap transition ${tab === key ? "brand-chip-on" : "bg-white/60 text-slate-600 ring-1 ring-white hover:bg-white"}`}>
            {label}
          </button>
        ))}
      </div>

      <div key={tab} className="page-enter mt-4">
        {tab === "orders" ? (
          orders.length === 0 ? (
            <Empty icon="🛍️" text="No orders yet." action={shop.shopEnabled ? <Link href={`/shop/${slug}#equipment`} className="brand-btn">Start shopping</Link> : null} />
          ) : (
            <ul className="rows-enter space-y-3">
              {orders.map((o) => (
                <li key={o.id} className="glass rounded-2xl p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-900">{o.reference}</span>
                      <StatusPill status={o.status === "paid" ? "delivered" : o.status} />
                    </div>
                    <span className="text-lg font-black text-slate-900">{money(o.totalCents)}</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-600">{o.items.map((i) => `${i.quantity} × ${i.name}`).join(" · ")}</p>
                  <p className="mt-1 text-xs text-slate-400">
                    {formatDateTime(o.soldAt)}
                    {o.discountCents ? ` · saved ${money(o.discountCents)}` : ""}
                    {o.deliveryAddress ? ` · deliver to ${o.deliveryAddress}` : ""}
                  </p>
                  <PaymentLine
                    item={o}
                    totalCents={o.totalCents}
                    money={money}
                    closed={o.status === "refunded"}
                    onPay={() => setPayFor({ kind: "order", reference: o.reference, balanceCents: o.balanceCents })}
                  />
                  <ServiceActions
                    canConfirm={o.canConfirm}
                    invoiceId={o.invoiceId}
                    confirming={busy === `o${o.id}`}
                    label="I received my order"
                    onConfirm={() => run(`o${o.id}`, { action: "confirm", orderId: o.id }, "Thanks! Your invoice is ready")}
                    onInvoice={() => openTab("invoices")}
                  />
                </li>
              ))}
            </ul>
          )
        ) : tab === "bookings" ? (
          hires.length === 0 ? (
            <Empty icon="🚚" text="No vehicle bookings yet." action={shop.rentalsEnabled ? <Link href={`/shop/${slug}#hire`} className="brand-btn">See vehicles</Link> : null} />
          ) : (
            <ul className="rows-enter space-y-3">
              {hires.map((b) => (
                <li key={b.id} className="glass rounded-2xl p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-900">{b.reference}</span>
                      <StatusPill status={b.status} />
                      {b.paymentStatus !== "unpaid" ? <StatusPill status={b.paymentStatus === "partial" || b.paymentStatus === "deposit" ? "part_paid" : b.paymentStatus} /> : null}
                    </div>
                    <span className="text-lg font-black text-slate-900">{money(b.totalCents)}</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-slate-800">{b.vehicleName}{b.withDriver ? " · with driver" : ""}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{formatDateTime(b.startAt)} → {formatDateTime(b.endAt)} · {b.days} day{b.days === 1 ? "" : "s"}</p>
                  {b.status === "request" ? (
                    <button type="button" disabled={busy === `c${b.id}`} onClick={() => run(`c${b.id}`, { action: "cancel_booking", bookingId: b.id }, "Booking request cancelled")} className="press mt-3 inline-flex items-center gap-2 rounded-lg bg-white/80 px-3 py-1.5 text-xs font-semibold text-rose-600 ring-1 ring-rose-200 hover:bg-rose-50">
                      {busy === `c${b.id}` ? <Spinner className="size-3" /> : null}
                      Cancel request
                    </button>
                  ) : null}
                  <PaymentLine
                    item={b}
                    totalCents={b.totalCents}
                    money={money}
                    closed={b.status === "cancelled" || b.paymentStatus === "refunded"}
                    onPay={() => setPayFor({ kind: "booking", reference: b.reference, balanceCents: b.balanceCents })}
                  />
                  <ServiceActions
                    canConfirm={b.canConfirm}
                    invoiceId={b.invoiceId}
                    confirming={busy === `b${b.id}`}
                    label="Confirm the hire is complete"
                    onConfirm={() => run(`b${b.id}`, { action: "confirm", bookingId: b.id }, "Thanks! Your invoice is ready")}
                    onInvoice={() => openTab("invoices")}
                  />
                </li>
              ))}
            </ul>
          )
        ) : tab === "invoices" ? (
          bills.length === 0 ? (
            <Empty icon="🧾" text="No invoices yet. You get one when you confirm a delivered order or a finished hire." action={null} />
          ) : (
            <ul className="rows-enter space-y-3">
              {bills.map((inv) => (
                <li key={inv.id} className={`glass rounded-2xl p-4 sm:p-5 ${inv.status === "refunded" ? "opacity-90" : ""}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-sm font-bold text-slate-900">{inv.number}</span>
                      <StatusPill status={inv.status === "refunded" ? "declined" : inv.status} />
                    </div>
                    <span className={`text-lg font-black ${inv.status === "refunded" ? "text-slate-400 line-through" : "text-slate-900"}`}>{money(inv.totalCents)}</span>
                  </div>
                  <p className="mt-2 text-sm text-slate-600">{inv.lines.map((l) => `${l.quantity} × ${l.name}`).join(" · ")}</p>
                  <p className="mt-1 text-xs text-slate-400">Issued {formatDate(inv.issuedAt)} · for {inv.sourceType === "sale" ? "order" : "booking"} {inv.reference}</p>
                  {inv.status === "refunded" ? (
                    <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 ring-1 ring-rose-200">
                      Refunded {money(inv.refundedCents)}{inv.refundedAt ? ` on ${formatDate(inv.refundedAt)}` : ""} — this invoice is declined.{inv.refundNote ? ` ${inv.refundNote}` : ""}
                    </p>
                  ) : inv.status === "refund_requested" ? (
                    <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-amber-200">Refund requested — {shop.org.name} will review it. “{inv.refundReason}”</p>
                  ) : inv.refundNote ? (
                    <p className="mt-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 ring-1 ring-slate-200">Refund request not approved: {inv.refundNote}</p>
                  ) : null}
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a href={`/shop/${slug}/account/invoice/${inv.docId}`} target="_blank" rel="noopener" className="brand-btn px-3 py-1.5 text-xs">View &amp; print</a>
                    {inv.status === "issued" ? (
                      <button type="button" onClick={() => setRefundFor(inv)} className="press rounded-lg bg-white/80 px-3 py-1.5 text-xs font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-white">Request a refund</button>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : tab === "notifications" ? (
          notes.length === 0 ? (
            <Empty icon="🔔" text="No notifications yet." action={null} />
          ) : (
            <ul className="rows-enter glass divide-y divide-white/60 overflow-hidden rounded-2xl">
              {notes.map((n) => (
                <li key={n.id} className={`flex gap-3 px-4 py-3.5 ${n.readAt ? "" : "brand-soft"}`}>
                  <span className="text-lg">{noticeIcon(n.kind)}</span>
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm ${n.readAt ? "text-slate-700" : "font-bold text-slate-900"}`}>{n.title}</p>
                    {n.body ? <p className="mt-0.5 text-xs leading-relaxed text-slate-500">{n.body}</p> : null}
                    <p className="mt-1 text-[10px] font-medium text-slate-400">{timeAgo(n.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )
        ) : (
          <Profile shop={shop} me={me} reload={reload} />
        )}
      </div>

      {payFor ? (
        <Modal open onClose={() => setPayFor(null)} title={`Send proof of payment · ${payFor.reference}`} description={`Balance still due: ${money(payFor.balanceCents)}`}>
          <PaymentProofForm
            slug={slug}
            kind={payFor.kind}
            reference={payFor.reference}
            balanceCents={payFor.balanceCents}
            money={money}
            instructions={shop.paymentInstructions}
            payerName={me.name}
            onCancel={() => setPayFor(null)}
            onSent={async (cents) => {
              setPayFor(null);
              toast.push({ title: `Proof of ${money(cents)} sent`, description: "We'll check it and let you know.", tone: "success" });
              await reload();
            }}
          />
        </Modal>
      ) : null}
      {refundFor ? (
        <RefundRequest
          invoice={refundFor}
          money={money}
          onClose={() => setRefundFor(null)}
          onSubmit={async (reason) => {
            await post(slug, { action: "request_refund", invoiceId: refundFor.id, reason });
            toast.push({ title: "Refund requested", description: `${shop.org.name} has been notified.`, tone: "success" });
            setRefundFor(null);
            await reload();
          }}
        />
      ) : null}
    </div>
  );
}

function ServiceActions({ canConfirm, invoiceId, confirming, label, onConfirm, onInvoice }: { canConfirm: boolean; invoiceId: number | null; confirming: boolean; label: string; onConfirm: () => void; onInvoice: () => void }) {
  if (invoiceId) {
    return (
      <button type="button" onClick={onInvoice} className="brand-text mt-3 inline-flex items-center gap-1.5 text-xs font-semibold hover:underline">
        🧾 Invoice issued — view
      </button>
    );
  }
  if (!canConfirm) return null;
  return (
    <div className="brand-soft mt-3 flex flex-wrap items-center gap-3 rounded-xl p-3">
      <p className="min-w-0 flex-1 text-xs text-slate-700">All done? Confirm to receive your invoice in your account and by email.</p>
      <button type="button" disabled={confirming} onClick={onConfirm} className="brand-btn px-3 py-1.5 text-xs">
        {confirming ? <Spinner className="size-3" /> : "✓"} {label}
      </button>
    </div>
  );
}

function RefundRequest({ invoice, money, onClose, onSubmit }: { invoice: Invoice; money: (c: number) => string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Request a refund — ${invoice.number}`}
      description={`Total ${money(invoice.totalCents)}. The company reviews every request.`}
      width="max-w-md"
      footer={
        <>
          <button type="button" className="press rounded-lg bg-white/70 px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200" onClick={onClose}>Cancel</button>
          <button
            type="button"
            className="brand-btn"
            disabled={busy || reason.trim().length < 5}
            onClick={async () => {
              setError(null);
              setBusy(true);
              try {
                await onSubmit(reason.trim());
              } catch (e) {
                setError(e instanceof Error ? e.message : "Couldn't send the request.");
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Spinner /> : null}
            Send request
          </button>
        </>
      }
    >
      <Field label="What went wrong?">
        <textarea className={`${inputClass} min-h-24`} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="e.g. The speaker arrived damaged." />
      </Field>
      {error ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p> : null}
    </Modal>
  );
}

function Empty({ icon, text, action }: { icon: string; text: string; action: React.ReactNode }) {
  return (
    <div className="glass flex flex-col items-center gap-3 rounded-3xl p-12 text-center">
      <span className="text-5xl">{icon}</span>
      <p className="font-semibold text-slate-700">{text}</p>
      {action}
    </div>
  );
}

function Profile({ shop, me, reload }: { shop: Storefront; me: Shopper; reload: () => Promise<void> }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: me.name, phone: me.phone ?? "", address: me.address ?? "", currentPassword: "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await post(shop.org.slug, { action: "profile", name: form.name, phone: form.phone, address: form.address, ...(form.password ? { password: form.password, currentPassword: form.currentPassword } : {}) });
      toast.push({ title: form.password ? "Profile and password saved" : "Profile saved", tone: "success" });
      setForm((f) => ({ ...f, currentPassword: "", password: "" }));
      await reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} className="glass grid gap-4 rounded-3xl p-5 sm:grid-cols-2 sm:p-6">
      <Field label="Full name"><input required className={inputClass} value={form.name} onChange={set("name")} /></Field>
      <Field label="Phone"><input type="tel" className={inputClass} value={form.phone} onChange={set("phone")} /></Field>
      <div className="sm:col-span-2">
        <Field label="Default delivery address"><textarea className={`${inputClass} min-h-16`} value={form.address} onChange={set("address")} /></Field>
      </div>
      <div className="border-t border-white/60 pt-4 sm:col-span-2">
        <p className="text-sm font-bold text-slate-900">Change password</p>
        <p className="text-xs text-slate-500">Leave blank to keep your current password. Changing it signs you out everywhere else.</p>
      </div>
      <Field label="Current password"><input type="password" className={inputClass} value={form.currentPassword} onChange={set("currentPassword")} autoComplete="current-password" /></Field>
      <Field label="New password"><input type="password" minLength={10} className={inputClass} value={form.password} onChange={set("password")} autoComplete="new-password" /></Field>
      {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700 sm:col-span-2">{error}</p> : null}
      <div className="sm:col-span-2">
        <button type="submit" disabled={busy} className="brand-btn px-6">{busy ? <Spinner /> : null}Save changes</button>
      </div>
    </form>
  );
}

/** Paid so far, balance, and the customer's last proof of payment. */
function PaymentLine({ item, totalCents, money, closed, onPay }: { item: Money; totalCents: number; money: (c: number) => string; closed: boolean; onPay: () => void }) {
  if (closed || totalCents <= 0) return null;
  const { paidCents, balanceCents, proof } = item;
  const waiting = proof?.status === "pending";
  return (
    <div className="mt-3 rounded-xl bg-white/60 p-3 ring-1 ring-white">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-slate-600">
          Paid <strong className="text-slate-900">{money(paidCents)}</strong> of {money(totalCents)}
        </span>
        {balanceCents > 0 ? (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-bold text-amber-800">Balance {money(balanceCents)}</span>
        ) : (
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">Paid in full</span>
        )}
      </div>
      {balanceCents > 0 ? (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(100, Math.round((paidCents / totalCents) * 100))}%` }} />
        </div>
      ) : null}
      {proof ? (
        <p className={`mt-2 text-xs ${proof.status === "rejected" ? "text-rose-700" : proof.status === "approved" ? "text-emerald-700" : "text-slate-600"}`}>
          {proof.status === "pending"
            ? `⏳ Your proof of ${money(proof.amountCents)} is being checked.`
            : proof.status === "approved"
              ? `✓ Your payment of ${money(proof.amountCents)} was confirmed.`
              : `✗ Payment of ${money(proof.amountCents)} not confirmed: ${proof.reviewNote ?? "please contact us"}.`}
        </p>
      ) : null}
      {balanceCents > 0 && !waiting ? (
        <button type="button" onClick={onPay} className="press mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 ring-1 ring-slate-200 hover:bg-slate-50">
          💳 Paid? Send proof of payment
        </button>
      ) : null}
    </div>
  );
}
