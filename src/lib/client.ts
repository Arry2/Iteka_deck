import { enqueue, newClientRef, type QueueKind, type QueuedRequest } from "@/lib/offline-queue";

export class ApiClientError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

/** The change was kept on this device and will be sent when the internet is back. */
export class OfflineQueuedError extends ApiClientError {
  entry: QueuedRequest;
  constructor(entry: QueuedRequest) {
    super("No internet: saved on this device. It will sync by itself when you're back online.", "queued", 0);
    this.entry = entry;
  }
}

export type OfflineOption = {
  kind: QueueKind;
  label: string;
  /** Shown in the "waiting to sync" list (e.g. an offline receipt). */
  preview?: Record<string, unknown>;
};

export async function api<T>(
  url: string,
  options: { method?: string; body?: unknown; offline?: OfflineOption } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  let body = options.body;
  // Writes that may be kept offline carry an id, so a resend is saved once.
  if (options.offline && method === "POST" && body && typeof body === "object" && !("clientRef" in body)) {
    body = { ...(body as Record<string, unknown>), clientRef: newClientRef() };
  }
  const queue = async () => {
    const entry = await enqueue({
      kind: options.offline!.kind,
      label: options.offline!.label,
      url,
      method: method as "POST" | "PATCH",
      body: (body ?? {}) as Record<string, unknown>,
      preview: options.offline!.preview,
    });
    throw new OfflineQueuedError(entry);
  };
  if (options.offline && typeof navigator !== "undefined" && navigator.onLine === false) return queue();

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
  } catch {
    if (options.offline) return queue();
    throw new ApiClientError(
      typeof navigator !== "undefined" && navigator.onLine === false
        ? "You're offline. This needs the internet — try again when you're connected."
        : "Couldn't reach the server. Check your connection and try again.",
      "offline",
      0,
    );
  }

  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const data = (payload ?? {}) as { error?: string; code?: string };
    if (options.offline && response.status === 503 && data.code === "offline") return queue();
    throw new ApiClientError(
      data.error ?? "Request failed. Please try again.",
      data.code ?? "error",
      response.status,
    );
  }

  return payload as T;
}
