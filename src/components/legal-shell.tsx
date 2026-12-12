import Link from "next/link";
import type { ReactNode } from "react";
import { LiquidBackground } from "@/components/liquid";
import { SupportLinks, type Support } from "@/components/support";
import { btn } from "@/components/styles";
import { LogoMark } from "@/components/logo";

/** Frame shared by the public Terms, Privacy and Why Itekadeck pages. */
export function LegalShell({ title, kicker, intro, support, updated, children }: { title: string; kicker: string; intro: ReactNode; support: Support; updated?: string; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <LiquidBackground />
      <header className="sticky top-0 z-40 border-b border-white/60 bg-white/55 backdrop-blur-xl">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-3.5">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="liquid-fill flex size-9 items-center justify-center rounded-xl shadow-md shadow-indigo-600/25"><LogoMark size={36} className="relative z-10" /></span>
            <span className="text-[17px] font-bold tracking-tight">Itekadeck</span>
          </Link>
          <nav className="flex items-center gap-1 text-sm font-medium text-slate-600">
            <Link href="/why" className="hidden rounded-lg px-3 py-2 hover:bg-white/70 sm:block">Why Itekadeck</Link>
            <Link href="/login" className="rounded-lg px-3 py-2 hover:bg-white/70">Sign in</Link>
            <Link href="/register" className={btn.primary}>Start free</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-12">
        <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">{kicker}</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-slate-900 sm:text-4xl">{title}</h1>
        <div className="mt-3 text-base leading-relaxed text-slate-600">{intro}</div>
        {updated ? <p className="mt-2 text-xs text-slate-400">Last updated {updated}</p> : null}
        <article className="legal glass mt-8 space-y-6 rounded-3xl p-6 text-[15px] leading-relaxed text-slate-700 sm:p-8" data-no-reveal>
          {children}
        </article>
      </main>
      <LegalFooter support={support} />
    </div>
  );
}

export function LegalFooter({ support }: { support: Support }) {
  return (
    <footer className="border-t border-white/60 bg-white/40 py-8 backdrop-blur">
      <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-5 text-sm text-slate-500 sm:flex-row">
        <div className="text-center sm:text-left">
          <p>© {new Date().getFullYear()} Itekadeck</p>
          <SupportLinks support={support} className="mt-1 block text-xs" />
        </div>
        <p className="flex flex-wrap items-center justify-center gap-4">
          <Link href="/why" className="hover:text-slate-900">Why Itekadeck</Link>
          <Link href="/terms" className="hover:text-slate-900">Terms</Link>
          <Link href="/privacy" className="hover:text-slate-900">Privacy</Link>
        </p>
      </div>
    </footer>
  );
}

/** A titled section inside a legal page. */
export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="mb-2 text-lg font-bold text-slate-900">{title}</h2>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
