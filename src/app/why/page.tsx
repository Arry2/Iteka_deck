import type { Metadata } from "next";
import Link from "next/link";
import { LiquidBackground } from "@/components/liquid";
import { LegalFooter } from "@/components/legal-shell";
import { InstallAppButton } from "@/components/pwa";
import { btn } from "@/components/styles";
import { formatMoney } from "@/lib/format";
import { getPlatform } from "@/lib/platform";
import { LogoMark } from "@/components/logo";

export const metadata: Metadata = {
  title: "Why Itekadeck — sales, stock, vehicle hire and your own website in one app",
  description: "Why shops and vehicle-hire businesses choose Itekadeck: one app for sales, stock, hires and a company website, that keeps working without internet.",
};
export const dynamic = "force-dynamic";

const REASONS = [
  { icon: "🧾", title: "Every sale, every receipt", body: "Record a sale in seconds and print an A4 invoice, an A5 copy or an 80 mm receipt. Stock goes down by itself, and you see what's running low before it runs out." },
  { icon: "📶", title: "Works without internet", body: "Install it on your phone or computer. When the connection drops, keep selling and editing products; everything syncs when you're back online." },
  { icon: "🚗", title: "Vehicle hire without double bookings", body: "A calendar for every vehicle, pick-up and return in one tap, and reminders for pick-ups, returns and late vehicles, so the same car is never promised twice." },
  { icon: "🌐", title: "Your own website", body: "Customers order products or request a car from your website, see what's in stock and when a car is free, and track their order with no account." },
  { icon: "📱", title: "Built for mobile money", body: "Customers send a MoMo message or receipt photo; your team checks it and approves. Part payments show the balance, and reminders go out until it's paid." },
  { icon: "🔒", title: "Your data stays yours", body: "Each company's data is kept apart, passwords are hashed, owners can use two-factor sign-in, and you can export your records at any time." },
] as const;

const BEFORE_AFTER = [
  ["Sales written in a notebook", "Every sale recorded with a receipt, totals ready every evening"],
  ["Counting stock by hand", "Stock updates with each sale and purchase; low-stock alerts"],
  ["Car bookings on WhatsApp, clashes by mistake", "One calendar per vehicle; overlaps are refused"],
  ["Customers call to ask what's available", "Your website shows stock and when each car is free"],
  ["\"Did they pay?\" questions", "Paid, balance due and proofs of payment on every order"],
  ["Nothing works when the network is down", "The app keeps working offline and syncs later"],
] as const;

export default async function WhyPage() {
  const { support, prices } = await getPlatform();
  return (
    <div className="min-h-screen">
      <LiquidBackground />
      <header className="sticky top-0 z-40 border-b border-white/60 bg-white/55 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="liquid-fill flex size-9 items-center justify-center rounded-xl shadow-md shadow-indigo-600/25"><LogoMark size={36} className="relative z-10" /></span>
            <span className="text-[17px] font-bold tracking-tight">Itekadeck</span>
          </Link>
          <nav className="flex items-center gap-1 text-sm font-medium text-slate-600">
            <Link href="/login" className="rounded-lg px-3 py-2 hover:bg-white/70">Sign in</Link>
            <Link href="/register" className={btn.accent}>Start free</Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-4xl px-5 pt-16 pb-10 text-center">
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Why Itekadeck</p>
          <h1 className="mt-3 text-4xl font-black tracking-tight text-slate-900 sm:text-5xl">
            Your shop, your fleet and your website,
            <br className="hidden sm:block" /> in one app that keeps working offline.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">
            Itekadeck replaces the notebook, the stock count and the WhatsApp booking list with one simple app for your phone and computer, made for businesses that get paid by mobile money.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/register" className={`${btn.accent} px-6 py-3 text-base`}>Start free</Link>
            <InstallAppButton className="press inline-flex items-center gap-2 rounded-lg bg-white/80 px-5 py-3 text-base font-semibold text-slate-800 ring-1 ring-slate-200 hover:bg-white" />
          </div>
          <p className="mt-3 text-xs text-slate-500">Starter is free for good. Pro from {formatMoney(prices.pro.monthlyCents, "USD")} a month.</p>
        </section>

        <section className="mx-auto grid max-w-6xl gap-4 px-5 pb-14 sm:grid-cols-2 lg:grid-cols-3">
          {REASONS.map((r) => (
            <article key={r.title} className="glass rounded-3xl p-6" data-reveal>
              <span className="text-3xl" aria-hidden>{r.icon}</span>
              <h2 className="mt-3 text-lg font-bold text-slate-900">{r.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{r.body}</p>
            </article>
          ))}
        </section>

        <section className="mx-auto max-w-4xl px-5 pb-16">
          <h2 className="text-center text-2xl font-black tracking-tight text-slate-900">Before and after Itekadeck</h2>
          <div className="glass mt-6 overflow-hidden rounded-3xl">
            <table className="w-full text-left text-sm">
              <thead className="bg-white/60 text-xs tracking-wider text-slate-500 uppercase">
                <tr><th className="px-5 py-3">Before</th><th className="px-5 py-3">With Itekadeck</th></tr>
              </thead>
              <tbody className="divide-y divide-white/70">
                {BEFORE_AFTER.map(([before, after]) => (
                  <tr key={before}>
                    <td className="px-5 py-3 text-slate-500">{before}</td>
                    <td className="px-5 py-3 font-semibold text-slate-800">✓ {after}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="mx-auto max-w-4xl px-5 pb-20">
          <div className="liquid-fill rounded-3xl p-8 text-center text-white shadow-xl shadow-indigo-600/25 sm:p-10">
            <h2 className="text-2xl font-black sm:text-3xl">Talk to a person, not a robot</h2>
            <p className="mx-auto mt-2 max-w-xl text-white/85">
              Itekadeck support helps you set up your products, vehicles and website. Call or WhatsApp {support.phone}, or write to {support.email}.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              <Link href="/register" className="rounded-lg bg-white px-5 py-2.5 text-sm font-bold text-indigo-700">Create your free account</Link>
              <a href={`tel:${support.phone.replace(/\s/g, "")}`} className="rounded-lg bg-white/15 px-5 py-2.5 text-sm font-bold text-white ring-1 ring-white/40">Call support</a>
            </div>
          </div>
        </section>
      </main>
      <LegalFooter support={support} />
    </div>
  );
}
