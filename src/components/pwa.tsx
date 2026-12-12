"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { flushQueue, listQueue, onQueueChange, removeQueued, retryQueued, setQueueOwner, type QueuedRequest } from "@/lib/offline-queue";
import { formatDateTime } from "@/lib/format";
import { inInstalledShell } from "@/lib/print";
import { Modal, useToast } from "@/components/ui";

/* ------------------------------------------------------------------ */
/* Install: one app for Android, iPhone/iPad, Windows, Mac and Linux    */
/* ------------------------------------------------------------------ */

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Registers the offline service worker (production builds only: it would fight live reload in development). */
export function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {
      /* private mode or blocked: the site still works online */
    });
  }, []);
  return null;
}

function isStandalone() {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    inInstalledShell()
  );
}

export function InstallAppButton({ className = "", onDone }: { className?: string; onDone?: () => void }) {
  const canPrompt = useSyncExternalStore(subscribe, () => Boolean(deferred), () => false);
  const installed = useSyncExternalStore(subscribe, isStandalone, () => false);
  const [help, setHelp] = useState(false);
  if (installed) return null;

  async function install() {
    if (deferred) {
      await deferred.prompt();
      await deferred.userChoice.catch(() => null);
      deferred = null;
      notify();
      onDone?.();
      return;
    }
    setHelp(true);
  }

  const ios = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
  return (
    <>
      <button type="button" onClick={install} className={className}>
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M10 3v9m0 0-3.5-3.5M10 12l3.5-3.5M4 14v1.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V14" />
        </svg>
        Install the app{canPrompt ? "" : "…"}
      </button>
      <Modal open={help} onClose={() => setHelp(false)} title="Install Itekadeck" description="One app for phone and computer. It opens in its own window and keeps working offline.">
        <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
          {ios ? (
            <>
              <li>Open this page in <strong>Safari</strong>.</li>
              <li>Tap the <strong>Share</strong> button (square with an arrow).</li>
              <li>Choose <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
            </>
          ) : (
            <>
              <li>
                <strong>Android (Chrome):</strong> menu <strong>⋮</strong> → <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
              </li>
              <li>
                <strong>Windows or Mac (Chrome or Edge):</strong> click the install icon at the right of the address bar, or menu → <strong>Install Itekadeck</strong>. It gets a Start-menu / Dock icon like any program.
              </li>
              <li>
                <strong>Mac (Safari):</strong> <strong>File</strong> → <strong>Add to Dock</strong>.
              </li>
            </>
          )}
          <li>Sign in once while online, so your pages are saved on the device.</li>
        </ol>
      </Modal>
    </>
  );
}

/** Removes every saved page and answer from this device (on sign-out or a new sign-in). */
export async function clearOfflineCopies() {
  try {
    // The AI assistant chat holds company figures too.
    sessionStorage.removeItem("itk-assistant-chat");
  } catch {
    /* private mode */
  }
  try {
    for (const key of await caches.keys()) if (key.startsWith("itk-pages") || key.startsWith("itk-api")) await caches.delete(key);
  } catch {
    /* no Cache API */
  }
}

/** Before signing out: warn about unsynced work, then remove saved pages. False = stay signed in. */
export async function prepareSignOut() {
  const count = await unsyncedCount();
  if (
    count > 0 &&
    !window.confirm(
      `${count} change${count === 1 ? "" : "s"} made offline ${count === 1 ? "hasn't" : "haven't"} reached the server yet. ${count === 1 ? "It stays" : "They stay"} on this device and sync the next time you sign in here. Sign out anyway?`,
    )
  ) {
    return false;
  }
  await clearOfflineCopies();
  return true;
}

/** Mounted on the sign-in page: nothing saved for the last person is shown to the next. */
export function ClearOfflineCopies() {
  useEffect(() => {
    void clearOfflineCopies();
  }, []);
  return null;
}

/** Number of changes on this device that haven't reached the server. */
export async function unsyncedCount() {
  try {
    return (await listQueue()).length;
  } catch {
    return 0;
  }
}

/* ------------------------------------------------------------------ */
/* Offline status, sync and saving pages ahead                         */
/* ------------------------------------------------------------------ */

const onlineSubscribe = (l: () => void) => {
  window.addEventListener("online", l);
  window.addEventListener("offline", l);
  return () => {
    window.removeEventListener("online", l);
    window.removeEventListener("offline", l);
  };
};

const WARM_EVERY_MS = 3 * 60 * 60 * 1000;

export function OfflineManager({ owner, warmUrls }: { owner: string; warmUrls: string[] }) {
  const router = useRouter();
  const toast = useToast();
  const online = useSyncExternalStore(onlineSubscribe, () => navigator.onLine, () => true);
  const [entries, setEntries] = useState<QueuedRequest[]>([]);
  const [open, setOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    setQueueOwner(owner);
  }, [owner]);

  const reload = useCallback(async () => {
    try {
      setEntries(await listQueue(owner));
    } catch {
      setEntries([]);
    }
  }, [owner]);

  const sync = useCallback(async () => {
    if (!navigator.onLine) return;
    setSyncing(true);
    try {
      const result = await flushQueue();
      if (result.sent > 0) {
        toast.push({ title: "Synced", description: `${result.sent} change${result.sent === 1 ? "" : "s"} made offline ${result.sent === 1 ? "is" : "are"} now saved online.`, tone: "success" });
        router.refresh();
      }
      if (result.failed > 0) {
        toast.push({ title: "Some changes need you", description: "The server refused one or more offline changes. Open the sync list to see why.", tone: "error" });
      }
    } finally {
      setSyncing(false);
      void reload();
    }
  }, [reload, router, toast]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => void reload());
    const off = onQueueChange(() => void reload());
    return () => {
      cancelAnimationFrame(frame);
      off();
    };
  }, [reload]);

  // Send waiting changes now, whenever the connection comes back, and every 30 s while some wait.
  const waiting = entries.filter((e) => e.status === "waiting").length;
  useEffect(() => {
    if (!online || waiting === 0) return;
    const first = setTimeout(() => void sync(), 800);
    const timer = setInterval(() => void sync(), 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [online, waiting, sync]);

  // Save the main pages on this device every few hours, so they open offline even if not visited.
  useEffect(() => {
    if (!online || !("serviceWorker" in navigator)) return;
    const key = `itk-warm:${owner}`;
    let last = 0;
    try {
      last = Number(localStorage.getItem(key) ?? 0);
    } catch {
      /* storage blocked */
    }
    if (Date.now() - last < WARM_EVERY_MS) return;
    const timer = setTimeout(async () => {
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      if (!reg?.active) return;
      reg.active.postMessage({ type: "warm", urls: [...new Set(["/dashboard", ...warmUrls])] });
      try {
        localStorage.setItem(key, String(Date.now()));
      } catch {
        /* storage blocked */
      }
    }, 4000);
    return () => clearTimeout(timer);
  }, [online, owner, warmUrls]);

  const failed = entries.filter((e) => e.status === "failed");
  if (online && entries.length === 0) return null;

  const tone = !online ? "bg-amber-500 text-white" : failed.length ? "bg-rose-600 text-white" : "bg-indigo-600 text-white";
  const label = !online
    ? `Offline${entries.length ? ` · ${entries.length} waiting to sync` : " · showing saved data"}`
    : failed.length
      ? `${failed.length} change${failed.length === 1 ? "" : "s"} couldn't sync`
      : syncing
        ? "Syncing…"
        : `${waiting} change${waiting === 1 ? "" : "s"} waiting to sync`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`fixed bottom-4 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap shadow-lg shadow-slate-900/20 ${tone}`}
        aria-live="polite"
      >
        <span className={`size-2 rounded-full ${online ? "bg-white" : "bg-white/70"} ${syncing ? "animate-pulse" : ""}`} aria-hidden />
        {label}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={online ? "Offline changes" : "You're offline"}
        description={
          online
            ? "Changes made on this device without internet. They are sent in the order they were made."
            : "You can keep recording sales and editing products. Everything else shows the last saved copy and needs the internet to change."
        }
        footer={
          <button type="button" disabled={!online || syncing || waiting === 0} onClick={() => void sync()} className="press rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
            {syncing ? "Syncing…" : "Sync now"}
          </button>
        }
      >
        {entries.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing waiting. Pages you opened before are available offline.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {entries.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-800">{e.label}</p>
                  <p className="text-xs text-slate-500">Saved {formatDateTime(new Date(e.createdAt))}</p>
                  {e.status === "failed" ? <p className="mt-1 text-xs font-medium text-rose-600">Not saved online: {e.error}</p> : null}
                </div>
                {e.status === "failed" ? (
                  <div className="flex shrink-0 gap-1.5">
                    <button type="button" className="rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 ring-1 ring-slate-200" onClick={() => void retryQueued(e.id).then(sync)}>
                      Try again
                    </button>
                    <button type="button" className="rounded-lg bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 ring-1 ring-rose-200" onClick={() => void removeQueued(e.id)}>
                      Discard
                    </button>
                  </div>
                ) : (
                  <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">Waiting</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </Modal>
    </>
  );
}
