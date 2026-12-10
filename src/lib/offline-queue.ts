/**
 * Changes made with no internet (new sales, new or edited products) wait here,
 * in the browser's IndexedDB, and are sent to the server in order once the
 * device is back online. Each entry belongs to one signed-in user in one
 * company, so a different person signing in on the same device never sends
 * someone else's work under their own name.
 *
 * Browser-only: import from client components.
 */

export type QueueKind = "sale" | "product";

export type QueuedRequest = {
  id: string;
  /** `${userId}:${orgId}` of whoever made the change. */
  owner: string;
  kind: QueueKind;
  label: string;
  url: string;
  method: "POST" | "PATCH";
  body: Record<string, unknown>;
  createdAt: number;
  attempts: number;
  /** waiting = will be sent; failed = the server refused it (see error). */
  status: "waiting" | "failed";
  error?: string;
  /** What the person saw when saving (e.g. an offline receipt), kept for display. */
  preview?: Record<string, unknown>;
};

const DB_NAME = "itekadeck-offline";
const STORE = "outbox";
const CHANGE_EVENT = "itekadeck:queue";

let currentOwner = "";
export const setQueueOwner = (owner: string) => {
  currentOwner = owner;
};
export const queueOwner = () => currentOwner;

export function newClientRef() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("This browser can't store offline work."));
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE, { keyPath: "id" });
      store.createIndex("owner", "owner");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = run(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req ? (req.result as T) : undefined);
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

function announce() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
  try {
    new BroadcastChannel(CHANGE_EVENT).postMessage("changed");
  } catch {
    /* older browsers: same-tab event is enough */
  }
}

export function onQueueChange(callback: () => void) {
  window.addEventListener(CHANGE_EVENT, callback);
  let channel: BroadcastChannel | null = null;
  try {
    channel = new BroadcastChannel(CHANGE_EVENT);
    channel.onmessage = callback;
  } catch {
    channel = null;
  }
  return () => {
    window.removeEventListener(CHANGE_EVENT, callback);
    channel?.close();
  };
}

export async function enqueue(entry: Omit<QueuedRequest, "id" | "owner" | "createdAt" | "attempts" | "status">) {
  if (!currentOwner) throw new Error("Sign in again to save work offline.");
  const full: QueuedRequest = { ...entry, id: newClientRef(), owner: currentOwner, createdAt: Date.now(), attempts: 0, status: "waiting" };
  await tx("readwrite", (s) => s.put(full));
  announce();
  return full;
}

/** Entries of the signed-in person, oldest first. */
export async function listQueue(owner = currentOwner): Promise<QueuedRequest[]> {
  if (!owner) return [];
  const all = ((await tx<QueuedRequest[]>("readonly", (s) => s.index("owner").getAll(owner))) ?? []) as QueuedRequest[];
  return all.sort((a, b) => a.createdAt - b.createdAt);
}

export async function removeQueued(id: string) {
  await tx("readwrite", (s) => s.delete(id));
  announce();
}

async function save(entry: QueuedRequest) {
  await tx("readwrite", (s) => s.put(entry));
}

let flushing: Promise<FlushResult> | null = null;
export type FlushResult = { sent: number; failed: number; waiting: number; stopped: "offline" | "signed_out" | null };

/**
 * Sends waiting entries in the order they were made. A server refusal (4xx:
 * not enough stock, a SKU already taken…) marks that entry failed for the
 * person to look at; a network or server error stops and tries again later.
 */
export function flushQueue(): Promise<FlushResult> {
  if (flushing) return flushing;
  flushing = (async () => {
    const result: FlushResult = { sent: 0, failed: 0, waiting: 0, stopped: null };
    try {
      const entries = (await listQueue()).filter((e) => e.status === "waiting");
      for (const entry of entries) {
        let response: Response;
        try {
          response = await fetch(entry.url, {
            method: entry.method,
            headers: { "Content-Type": "application/json", "X-Offline-Sync": "1" },
            body: JSON.stringify(entry.body),
            cache: "no-store",
          });
        } catch {
          result.stopped = "offline";
          break;
        }
        const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
        if (response.ok) {
          await tx("readwrite", (s) => s.delete(entry.id));
          result.sent += 1;
          continue;
        }
        if (response.status === 503 && data.code === "offline") {
          result.stopped = "offline";
          break;
        }
        if (response.status === 401) {
          result.stopped = "signed_out";
          break;
        }
        if (response.status >= 500 || response.status === 429) {
          entry.attempts += 1;
          await save(entry);
          result.stopped = "offline";
          break;
        }
        entry.status = "failed";
        entry.attempts += 1;
        entry.error = data.error ?? `The server refused it (${response.status}).`;
        await save(entry);
        result.failed += 1;
      }
      result.waiting = (await listQueue()).filter((e) => e.status === "waiting").length;
    } finally {
      flushing = null;
      announce();
    }
    return result;
  })();
  return flushing;
}

/** Put a refused entry back in line (after fixing stock, say). */
export async function retryQueued(id: string) {
  const all = await listQueue();
  const entry = all.find((e) => e.id === id);
  if (!entry) return;
  entry.status = "waiting";
  entry.error = undefined;
  await save(entry);
  announce();
}
