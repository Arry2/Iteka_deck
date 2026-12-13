import Link from "next/link";
import { LiquidBackground } from "@/components/liquid";
import { LanguageSwitch } from "@/components/language-switch";
import { btn } from "@/components/styles";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import { availableDemoAccounts, DEMO_PASSWORD, demoDataEnabled, ensureSeeded } from "@/lib/seed";
import { PLAN_LIST } from "@/lib/plans";
import { formatMoney } from "@/lib/format";
import { getPlatform } from "@/lib/platform";
import { SupportLinks } from "@/components/support";
import { LogoMark } from "@/components/logo";

export const dynamic = "force-dynamic";

const FEATURES = [
  {
    icon: "📈",
    title: "Sales that explain themselves",
    body: "Every invoice, discount and tax line is captured. Monthly rollups, top products and margin per sale update instantly.",
  },
  {
    icon: "📦",
    title: "Stock that stays honest",
    body: "Sales deduct stock, purchases add it back, and adjustments record damage, recounts and shrinkage with a full audit trail.",
  },
  {
    icon: "👥",
    title: "Customers worth remembering",
    body: "Tiered contacts, notes, spend history and purchase frequency so your team never sells blind.",
  },
  {
    icon: "🛒",
    title: "Purchases & suppliers",
    body: "Raise purchase orders, receive them into stock and keep landed costs against every SKU.",
  },
  {
    icon: "🚚",
    title: "Car & truck hire",
    body: "A fleet board and bookings calendar with live availability, double-booking protection, deposits and drivers.",
  },
  {
    icon: "🛍️",
    title: "Your own online shop",
    body: "Sell equipment and take vehicle hire requests 24/7. Orders land straight in Sales and Bookings.",
  },
  {
    icon: "🛡️",
    title: "Security built in",
    body: "Two-factor sign-in, encrypted sessions, account lockout and strict company isolation on every request.",
  },
  {
    icon: "🔐",
    title: "Plans with real gates",
    body: "Free tier covers the basics. Paid plans unlock purchases, adjustments, exports and team seats.",
  },
  {
    icon: "👑",
    title: "Owner-controlled access",
    body: "The workspace owner grants or revokes paid access, changes plans and suspends accounts in one place.",
  },
];

export default async function LandingPage() {
  try {
    await ensureSeeded();
  } catch (error) {
    console.error("[seed]", error);
  }
  const session = await getSession().catch(() => null);
  if (session) redirect("/dashboard");
  const demoAccounts = demoDataEnabled() ? await availableDemoAccounts().catch(() => []) : [];
  const demo = demoAccounts.length > 0;
  const platform = await getPlatform();

  return (
    <div className="min-h-screen">
      <LiquidBackground />
      <header className="sticky top-0 z-40 border-b border-white/60 bg-white/55 shadow-sm shadow-slate-900/5 backdrop-blur-xl backdrop-saturate-150">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="liquid-fill flex size-9 items-center justify-center rounded-xl shadow-md shadow-indigo-600/25"><LogoMark size={36} className="relative z-10" /></span>
            <span className="text-[17px] font-bold tracking-tight">Itekadeck</span>
          </Link>
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <Link href="/why" className="transition hover:text-slate-900">Why Itekadeck</Link>
            <a href="#features" className="transition hover:text-slate-900">Features</a>
            <a href="#pricing" className="transition hover:text-slate-900">Pricing</a>
            {demo ? (
              <a href="#demo" className="transition hover:text-slate-900">Demo logins</a>
            ) : null}
          </nav>
          <div className="flex items-center gap-2">
            <div className="hidden sm:block">
              <LanguageSwitch compact short />
            </div>
            <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900">
              Sign in
            </Link>
            <Link
              href="/register"
              className={btn.accent}
            >
              Start free
            </Link>
          </div>
        </div>
      </header>

      <section className="relative overflow-hidden">
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 py-16 md:grid-cols-2 md:py-24">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-semibold text-indigo-700 shadow-sm">
              <span className="size-1.5 rounded-full bg-indigo-500" />
              Built for sellers who outgrew spreadsheets
            </span>
            <h1 className="mt-5 text-4xl leading-[1.05] font-black tracking-tight text-slate-900 sm:text-5xl">
              Run your whole{" "}
              <span className="text-gradient-animated">sales, stock &amp; hire</span>{" "}
              from one dashboard.
            </h1>
            <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-slate-600">
              Customers, products, invoices, purchase orders, stock, car &amp; truck bookings and your own online shop —
              connected, audited and secured. Start free, upgrade when your team grows.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/register"
                className={`${btn.accent} rounded-xl px-5 py-3`}
              >
                Create free account
                <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M4 10h11M11 5l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </Link>
              <Link
                href="/login"
                className={`${btn.outline} rounded-xl px-5 py-3`}
              >
                {demo ? "Explore the demo" : "Sign in"}
              </Link>
            </div>
            <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-slate-200 pt-6">
              {(demo
                ? [
                    ["190+", "demo invoices"],
                    ["8 months", "of sales history"],
                    ["3 companies", "with isolated data"],
                  ]
                : [
                    ["Multi-company", "isolated workspaces"],
                    ["Owner · Admin · Staff", "team roles"],
                    ["MoMo & card", "subscription billing"],
                  ]
              ).map(([value, label]) => (
                <div key={label}>
                  <dt className="text-xl font-bold tracking-tight text-slate-900">{value}</dt>
                  <dd className="mt-0.5 text-xs font-medium text-slate-500">{label}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="animate-fade-up relative" style={{ animationDelay: "80ms" }}>
            <div className="rounded-2xl glass p-4 shadow-2xl shadow-slate-900/10">
              <div className="flex items-center gap-1.5 pb-3">
                <span className="size-2.5 rounded-full bg-rose-400" />
                <span className="size-2.5 rounded-full bg-amber-400" />
                <span className="size-2.5 rounded-full bg-emerald-400" />
              </div>
              <div className="grid grid-cols-3 gap-3">
                {[
                  ["Revenue", "$48.2k", "+18.4%", "text-emerald-600"],
                  ["Orders", "312", "+9.1%", "text-emerald-600"],
                  ["Low stock", "6 SKUs", "reorder now", "text-amber-600"],
                ].map(([label, value, delta, tone]) => (
                  <div key={label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                    <p className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">{label}</p>
                    <p className="mt-1 text-lg font-bold tracking-tight text-slate-900">{value}</p>
                    <p className={`text-[11px] font-semibold ${tone}`}>{delta}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3 rounded-xl border border-slate-200 p-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700">Monthly sales</p>
                  <p className="text-[11px] font-medium text-slate-400">Last 8 months</p>
                </div>
                <div className="mt-3 flex h-28 items-end gap-1.5">
                  {[38, 45, 41, 58, 63, 59, 74, 88].map((height, i) => (
                    <div key={i} className="flex h-full flex-1 items-end">
                      <div
                        className="animate-grow-bar w-full rounded-t-md bg-gradient-to-t from-indigo-500 to-violet-400"
                        style={{ height: `${height}%`, animationDelay: `${i * 60}ms` }}
                      />
                    </div>
                  ))}
                </div>
              </div>
              <div className="mt-3 space-y-2">
                {[
                  ["INV-1098", "Nimbus Labs", "$1,284.00", "Paid"],
                  ["INV-1097", "Harbor House Hotels", "$642.50", "Pending"],
                  ["PO-0516", "Shenzhen Apex Electronics", "$4,310.00", "Received"],
                ].map(([ref, who, amount, status]) => (
                  <div
                    key={ref}
                    className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2 text-xs"
                  >
                    <span className="font-mono font-semibold text-slate-500">{ref}</span>
                    <span className="max-w-[9rem] truncate font-medium text-slate-700">{who}</span>
                    <span className="font-semibold text-slate-900">{amount}</span>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700 ring-1 ring-emerald-200 ring-inset">
                      {status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl px-5 py-16 md:py-20">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-black tracking-tight text-slate-900">Everything the sales floor needs</h2>
          <p className="mt-3 text-[17px] text-slate-600">
            One data model behind every screen — so a refund in sales actually puts stock back on the shelf.
          </p>
        </div>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => (
            <div
              key={feature.title}
              data-reveal className="group glass glass-hover rounded-2xl p-5"
            >
              <div className="grid-bg flex size-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xl">
                {feature.icon}
              </div>
              <h3 className="mt-4 text-[15px] font-bold tracking-tight text-slate-900">{feature.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{feature.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="pricing" className="py-16 md:py-20">
        <div className="mx-auto max-w-6xl px-5">
          <div className="max-w-2xl">
            <h2 className="text-3xl font-black tracking-tight text-slate-900">Simple, gated plans</h2>
            <p className="mt-3 text-[17px] text-slate-600">
              Pay by card and get instant access. Owners can also grant a paid plan to any teammate without a
              transaction.
            </p>
          </div>
          <div className="mt-10 grid gap-5 lg:grid-cols-3">
            {PLAN_LIST.map((plan) => (
              <div
                key={plan.id}
                className={`relative flex flex-col rounded-2xl border bg-white p-6 shadow-sm ${
                  plan.highlight ? "border-indigo-300 shadow-lg shadow-indigo-600/10" : "border-slate-200"
                }`}
              >
                {plan.badge ? (
                  <span
                    className={`absolute -top-3 left-6 rounded-full px-3 py-1 text-[11px] font-bold ${
                      plan.highlight ? "bg-indigo-600 text-white" : "bg-slate-900 text-white"
                    }`}
                  >
                    {plan.badge}
                  </span>
                ) : null}
                <h3 className="text-lg font-bold tracking-tight text-slate-900">{plan.name}</h3>
                <p className="mt-1 text-sm text-slate-500">{plan.tagline}</p>
                <p className="mt-5 flex items-baseline gap-1">
                  <span className="text-4xl font-black tracking-tight text-slate-900">
                    {platform.prices[plan.id].monthlyCents === 0 ? "$0" : formatMoney(platform.prices[plan.id].monthlyCents).replace(".00", "")}
                  </span>
                  <span className="text-sm font-medium text-slate-500">/ month</span>
                </p>
                <ul className="mt-6 flex-1 space-y-2.5">
                  {plan.features.map((feature) => (
                    <li key={feature.label} className="flex items-start gap-2.5 text-sm">
                      <span
                        className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${
                          feature.included ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-400"
                        }`}
                      >
                        {feature.included ? "✓" : "—"}
                      </span>
                      <span className={feature.included ? "text-slate-700" : "text-slate-400 line-through"}>
                        {feature.label}
                      </span>
                    </li>
                  ))}
                </ul>
                <Link
                  href="/register"
                  className={`mt-6 rounded-xl px-4 py-2.5 text-center text-sm font-semibold transition ${
                    plan.highlight
                      ? "bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-600/25 hover:from-indigo-500 hover:to-violet-500"
                      : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
                  }`}
                >
                  {plan.monthlyCents === 0 ? "Start free" : `Choose ${plan.name}`}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {demo ? (
      <section id="demo" className="mx-auto max-w-6xl px-5 py-16 md:py-20">
        <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-900 to-slate-800 p-8 text-white shadow-xl md:p-10">
          <h2 className="text-2xl font-black tracking-tight">Try it with seeded demo data</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-300">
            The workspace is pre-loaded with eight months of sales, purchase orders and stock movements. Use any
            account below — password <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-xs">{DEMO_PASSWORD}</code>.
          </p>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {demoAccounts.map(({ email, label }) => [
              email,
              label,
              ({
                "owner@saledeck.io": "Runs the platform: plans, accounts and payouts — but sees no company's sales or stock.",
                "dana@saledeck.io": "Runs Northwind, which chose Sales deck + Online shop: full access, billing, team and branding.",
                "ravi@saledeck.io": "Staff seat at Northwind: records sales but can't delete or change billing.",
                "lena@saledeck.io": "A separate company that chose only the Sales deck — none of Northwind's data.",
                "moses@saledeck.io": "Chose Logistics only: fleet, bookings calendar and its own booking site.",
                "nadia@saledeck.io": "Shop manager role: products, photos, sale prices, discount codes and shop settings — no billing, team or branding.",
                "eric@saledeck.io": "Dispatcher role: confirms bookings and hand-overs — can't change rates or the fleet.",
              } as Record<string, string>)[email] ?? "",
            ]).map(([email, role, note]) => (
              <div key={email} className="rounded-xl border border-white/10 bg-white/5 p-4">
                <p className="font-mono text-sm font-semibold text-indigo-200">{email}</p>
                <p className="mt-1 text-xs font-semibold tracking-wide text-white uppercase">{role}</p>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">{note}</p>
              </div>
            ))}
          </div>
          <Link
            href="/login"
            className="mt-8 inline-flex items-center gap-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-slate-900 transition hover:bg-slate-100"
          >
            Sign in to the demo
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M4 10h11M11 5l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </Link>
        </div>
      </section>
      ) : null}

      <footer className="border-t border-white/60 bg-white/40 py-8 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-5 text-sm text-slate-500 sm:flex-row">
          <div className="text-center sm:text-left">
            <p>© {new Date().getFullYear()} Itekadeck{demo ? " · demo data enabled" : ""}</p>
            <SupportLinks support={platform.support} className="mt-1 block text-xs" />
          </div>
          <div className="w-28">
            <LanguageSwitch compact short />
          </div>
          <p className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/why" className="transition hover:text-slate-900">Why Itekadeck</Link>
            <Link href="/terms" className="transition hover:text-slate-900">Terms</Link>
            <Link href="/privacy" className="transition hover:text-slate-900">Privacy</Link>
            <Link href="/login" className="transition hover:text-slate-900">Sign in</Link>
          </p>
        </div>
      </footer>
    </div>
  );
}
