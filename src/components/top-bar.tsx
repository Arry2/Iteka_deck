"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { formatZoned, zonedParts } from "@/lib/format";
import { SupportLinks, telHref, type Support } from "@/components/support";
import { useToast } from "@/components/ui";
import { InstallAppButton, prepareSignOut } from "@/components/pwa";
import { ThemeSwitch } from "@/components/theme-switch";
import { LanguageSwitch } from "@/components/language-switch";
import { placeUnder } from "@/lib/popover";

function greeting(hour: number) {
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/**
 * Top of every dashboard page: a greeting, a live clock (company time zone),
 * and a settings button with Exit. `serverNow` keeps the first render identical
 * on the server and in the browser; the clock then ticks every second.
 */
export function TopBar({
  name,
  serverNow,
  support,
  links,
}: {
  name: string;
  serverNow: number;
  support: Support;
  links: Array<{ href: string; label: string }>;
}) {
  const [now, setNow] = useState(serverNow);
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const router = useRouter();
  const toast = useToast();

  useEffect(() => {
    // Tick on the second boundary so the clock never looks a second behind.
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      setNow(Date.now());
      timer = setInterval(() => setNow(Date.now()), 1000);
    }, 1000 - (Date.now() % 1000));
    return () => {
      clearTimeout(start);
      if (timer) clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = button.current?.getBoundingClientRect();
      if (r) setPos(placeUnder(r, 256));
    };
    place();
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  async function exit() {
    if (!(await prepareSignOut())) return;
    setLeaving(true);
    try {
      await api("/api/auth/logout", { method: "POST" });
      router.replace("/login");
      router.refresh();
    } catch {
      setLeaving(false);
      toast.push({ title: "Could not sign out", tone: "error" });
    }
  }

  const hour = zonedParts(now).hour;
  const first = name.trim().split(/\s+/)[0] || name;

  return (
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold text-slate-900">
          {greeting(hour)}, {first}
        </p>
        <p className="text-[13px] text-slate-500">{formatZoned(now, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
      </div>
      <div className="flex items-center gap-2">
        <div
          className="flex items-center gap-1.5 px-1 text-[13px] text-slate-600 tabular-nums"
          aria-label="Current time"
          role="timer"
          suppressHydrationWarning
        >
          <svg viewBox="0 0 20 20" className="size-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <circle cx="10" cy="10" r="7.5" />
            <path d="M10 5.5V10l3 2" />
          </svg>
          {formatZoned(now, { hour: "2-digit", minute: "2-digit", hour12: false })}
        </div>
        <button
          ref={button}
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label="Settings"
          className="flex size-9 items-center justify-center rounded-lg border border-slate-300/70 bg-white text-slate-600 transition-colors hover:border-slate-400/70 hover:text-slate-900"
        >
          <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z" />
            <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
          </svg>
        </button>
      </div>
      {open && pos
        ? createPortal(
            <>
              <div className="fixed inset-0 z-[80]" onClick={() => setOpen(false)} />
              <div
                role="menu"
                className="animate-spring-in fixed z-[81] overflow-x-hidden overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white shadow-xl shadow-slate-900/10"
                style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
              >
                <div className="py-1.5">
                  {links.map((l) => (
                    <Link key={l.href} href={l.href} role="menuitem" onClick={() => setOpen(false)} className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50">
                      {l.label}
                    </Link>
                  ))}
                </div>
                <div className="border-t border-slate-100 px-3 py-2.5">
                  <p className="mb-1.5 px-1 text-xs text-slate-500">Appearance</p>
                  <ThemeSwitch compact />
                  <p className="mt-2.5 mb-1.5 px-1 text-xs text-slate-500">Language</p>
                  <LanguageSwitch compact />
                </div>
                <InstallAppButton
                  onDone={() => setOpen(false)}
                  className="flex w-full items-center gap-2 border-t border-slate-100 px-4 py-2.5 text-left text-sm font-medium text-indigo-700 hover:bg-slate-50"
                />
                <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
                  <p className="font-medium text-slate-800">Need help? Itekadeck support</p>
                  <a href={telHref(support.phone)} className="mt-1 block hover:underline">{support.phone}</a>
                  <a href={`mailto:${support.email}`} className="block hover:underline">{support.email}</a>
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={exit}
                  disabled={leaving}
                  className="flex w-full items-center gap-2 border-t border-slate-100 px-4 py-2.5 text-left text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                >
                  <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M8 4H4.5A1.5 1.5 0 0 0 3 5.5v9A1.5 1.5 0 0 0 4.5 16H8M13 6l4 4-4 4M17 10H8" />
                  </svg>
                  {leaving ? "Signing out…" : "Sign out"}
                </button>
              </div>
            </>,
            document.body,
          )
        : null}
    </div>
  );
}

/** Bottom of every dashboard page. */
export function DashboardFooter({ support }: { support: Support }) {
  return (
    <footer className="mt-12 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 pt-4 text-xs text-slate-500">
      <SupportLinks support={support} label="Need help? Itekadeck support" />
      <span className="flex items-center gap-3">
        <Link href="/terms" className="hover:text-slate-700">Terms</Link>
        <Link href="/privacy" className="hover:text-slate-700">Privacy</Link>
        <Link href="/" className="text-slate-500 hover:text-slate-700">Powered by Itekadeck 2026</Link>
      </span>
    </footer>
  );
}
