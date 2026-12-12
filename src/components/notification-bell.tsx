"use client";

import { UiIcon } from "@/components/icons";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { placeUnder } from "@/lib/popover";

export type NotificationItem = {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};
type Feed = { items: NotificationItem[]; unread: number; loaded: boolean };

const ICON: Record<string, string> = {
  online_order: "🛒",
  booking_request: "📅",
  booking_cancelled: "✖️",
  invoice_issued: "🧾",
  invoice_refunded: "↩️",
  refund_requested: "↩️",
  refund_declined: "💬",
  pickup_reminder: "🔑",
  return_reminder: "⏰",
  overdue_reminder: "🚨",
};
export const noticeIcon = (kind: string) =>
  ICON[kind] ??
  (kind.startsWith("booking_")
    ? "🚗"
    : kind.startsWith("order_")
      ? "📦"
      : "🔔");

/** The same, as a line icon (staff app). */
const KIND_ICON: Record<string, string> = {
  online_order: "cart",
  booking_request: "calendar",
  invoice_issued: "receipt",
  refund_declined: "chat",
  pickup_reminder: "key",
  overdue_reminder: "alert",
};
const noticeIconName = (kind: string) =>
  KIND_ICON[kind] ?? (kind.startsWith("booking_") ? "car" : kind.startsWith("order_") || kind.startsWith("invoice_") || kind.startsWith("refund_") ? "receipt" : "bell");

export function timeAgo(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/* One shared poller for every bell on the page (mobile + desktop layouts). */
let feed: Feed = { items: [], unread: 0, loaded: false };
const listeners = new Set<() => void>();
let poll: ReturnType<typeof setInterval> | null = null;
const emit = () => listeners.forEach((l) => l());
async function refresh() {
  try {
    const res = await fetch("/api/notifications", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as {
      notifications: NotificationItem[];
      unread: number;
    };
    feed = { items: data.notifications, unread: data.unread, loaded: true };
    emit();
  } catch {
    /* offline — try again next tick */
  }
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!poll) {
    void refresh();
    poll = setInterval(
      () => document.visibilityState === "visible" && void refresh(),
      45_000,
    );
  }
  return () => {
    listeners.delete(listener);
    if (!listeners.size && poll) {
      clearInterval(poll);
      poll = null;
    }
  };
}
async function markRead(ids?: number[]) {
  feed = {
    ...feed,
    items: feed.items.map((n) =>
      !ids || ids.includes(n.id)
        ? { ...n, readAt: n.readAt ?? new Date().toISOString() }
        : n,
    ),
    unread: ids
      ? Math.max(
          0,
          feed.unread -
            feed.items.filter((n) => ids.includes(n.id) && !n.readAt).length,
        )
      : 0,
  };
  emit();
  await fetch("/api/notifications", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(ids ? { ids } : {}),
  }).catch(() => undefined);
}
const EMPTY: Feed = { items: [], unread: 0, loaded: false };

export function NotificationBell({ tone }: { tone: "dark" | "light" }) {
  const state = useSyncExternalStore(
    subscribe,
    () => feed,
    () => EMPTY,
  );
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number; maxHeight: number }>({ top: 0, left: 8, width: 352, maxHeight: 480 });
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) =>
      !box.current?.contains(e.target as Node) &&
      !panel.current?.contains(e.target as Node) &&
      close();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    // The panel is fixed on screen: when the page itself scrolls or resizes, close it.
    const onScroll = (e: Event) => {
      if (panel.current?.contains(e.target as Node)) return;
      close();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        ref={button}
        onClick={() => {
          // Fixed positioning: the sidebar scrolls, so an absolute panel would be clipped.
          const r = button.current?.getBoundingClientRect();
          // Always fully on screen, whatever side of the screen the bell is on.
          if (r) setPos(placeUnder(r, 352, tone === "dark" ? "left" : "right"));
          setOpen((o) => !o);
          if (!open) void refresh();
        }}
        aria-label={`Notifications${state.unread ? `, ${state.unread} unread` : ""}`}
        className={`press relative flex size-9 items-center justify-center rounded-xl transition ${tone === "dark" ? "text-slate-300 hover:bg-white/10 hover:text-white" : "text-slate-600 hover:bg-slate-100"}`}
      >
        <svg
          viewBox="0 0 24 24"
          className={`size-5 ${state.unread ? "bell-ring" : ""}`}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M6 9a6 6 0 1 1 12 0c0 4.5 2 6 2 6H4s2-1.5 2-6Zm4 9a2 2 0 0 0 4 0" />
        </svg>
        {state.unread ? (
          <span
            key={state.unread}
            className="cart-bump absolute -top-0.5 -right-0.5 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-semibold text-white ring-2 ring-slate-900/10"
          >
            {state.unread > 99 ? "99+" : state.unread}
          </span>
        ) : null}
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={panel}
              role="dialog"
              aria-label="Notifications"
              style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.maxHeight }}
              className="animate-fade-in fixed z-[70] flex flex-col overflow-hidden rounded-xl bg-white text-slate-800 shadow-xl shadow-slate-900/15 ring-1 ring-slate-200"
            >
              <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-slate-50/80 px-4 py-3">
                <p className="text-sm font-semibold text-slate-900">
                  Notifications
                </p>
                {state.unread ? (
                  <button
                    type="button"
                    className="text-xs font-semibold text-indigo-600 hover:underline"
                    onClick={() => void markRead()}
                  >
                    Mark all read
                  </button>
                ) : null}
              </div>
              <ul className="rows-enter min-h-0 flex-1 overflow-y-auto overscroll-contain">
                {!state.loaded ? (
                  <li className="px-4 py-8 text-center text-sm text-slate-500">
                    Loading…
                  </li>
                ) : state.items.length === 0 ? (
                  <li className="px-4 py-10 text-center text-sm text-slate-500">
                    <span className="mx-auto mb-2 grid size-10 place-items-center rounded-full bg-slate-100 text-slate-500"><UiIcon name="bell" className="size-5" /></span>You&apos;re
                    all caught up.
                  </li>
                ) : (
                  state.items.map((n) => {
                    const inner = (
                      <>
                        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600">
                          <UiIcon name={noticeIconName(n.kind)} className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-[13px] leading-snug ${n.readAt ? "text-slate-600" : "font-semibold text-slate-900"}`}
                          >
                            {n.title}
                          </span>
                          {n.body ? (
                            <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500">
                              {n.body}
                            </span>
                          ) : null}
                          <span className="mt-1 block text-[10px] font-medium text-slate-400">
                            {timeAgo(n.createdAt)}
                          </span>
                        </span>
                        {!n.readAt ? (
                          <span className="mt-1.5 size-2 shrink-0 rounded-full bg-indigo-500" />
                        ) : null}
                      </>
                    );
                    const cls = `flex gap-3 border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 ${n.readAt ? "" : "bg-indigo-50/70"}`;
                    return (
                      <li key={n.id}>
                        {n.link && n.link.startsWith("/") ? (
                          <Link
                            href={n.link}
                            className={cls}
                            onClick={() => {
                              void markRead([n.id]);
                              close();
                            }}
                          >
                            {inner}
                          </Link>
                        ) : (
                          <button
                            type="button"
                            className={`${cls} w-full`}
                            onClick={() => void markRead([n.id])}
                          >
                            {inner}
                          </button>
                        )}
                      </li>
                    );
                  })
                )}
              </ul>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
