import "server-only";

import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { isMySql } from "@/db/dialect";
import { rowsOf } from "@/db/crud";

/**
 * Fixed-window counters stored in the `rate_limits` table, so limits and
 * account lockouts survive restarts, redeploys and multiple instances.
 * Keys are SHA-256 hashed — no emails or IPs are stored in the table.
 * If the database is unreachable it falls back to an in-memory window.
 */

export class RateLimitError extends Error {
  retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super(`Too many attempts. Try again in ${Math.max(1, Math.ceil(retryAfterSeconds / 60))} minute(s).`);
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const memory = (globalThis as typeof globalThis & { __saledeckRate?: Map<string, { hits: number; resetAt: number }> })
  .__saledeckRate ?? new Map<string, { hits: number; resetAt: number }>();
(globalThis as typeof globalThis & { __saledeckRate?: typeof memory }).__saledeckRate = memory;

/** DB timestamps are UTC; MySQL hands raw ones back as "YYYY-MM-DD hh:mm:ss.sss" with no zone. */
function utcMillis(value: Date | string) {
  if (value instanceof Date) return value.getTime();
  const text = String(value).trim();
  const zoned = /[zZ]|[+-]\d\d(:?\d\d)?$/.test(text) ? text : `${text.replace(" ", "T")}Z`;
  return new Date(zoned).getTime();
}

const digest = (key: string) => createHash("sha256").update(key).digest("hex");

function memoryPeek(key: string, now: number) {
  const entry = memory.get(key);
  return entry && entry.resetAt > now ? entry : null;
}

function memoryHit(key: string, windowMs: number, now: number) {
  const entry = memoryPeek(key, now) ?? { hits: 0, resetAt: now + windowMs };
  entry.hits += 1;
  memory.set(key, entry);
  if (memory.size > 5000) for (const [k, v] of memory) if (v.resetAt <= now) memory.delete(k);
  return entry;
}

async function peek(key: string): Promise<{ hits: number; resetAt: number } | null> {
  const now = Date.now();
  try {
    const rows = rowsOf<{ hits: number | string; reset_at: Date | string }>(
      await db.execute(sql`select hits, reset_at from rate_limits where ${sql.identifier("key")} = ${digest(key)}`),
    );
    const row = rows[0];
    if (!row) return null;
    const resetAt = utcMillis(row.reset_at);
    return resetAt > now ? { hits: Number(row.hits), resetAt } : null;
  } catch {
    return memoryPeek(key, now);
  }
}

/** Adds one hit and returns the count inside the current window. */
export async function recordHit(key: string, windowMs: number): Promise<number> {
  const now = new Date();
  const reset = new Date(now.getTime() + windowMs);
  const k = digest(key);
  try {
    if (isMySql) {
      // Assignments run left to right: `hits` is decided while reset_at is still the old value.
      await db.execute(sql`
        insert into rate_limits (\`key\`, hits, reset_at) values (${k}, 1, ${reset})
        on duplicate key update
          hits = if(reset_at > ${now}, hits + 1, 1),
          reset_at = if(reset_at > ${now}, reset_at, values(reset_at))`);
      const [row] = rowsOf<{ hits: number }>(await db.execute(sql`select hits from rate_limits where \`key\` = ${k}`));
      return Number(row?.hits ?? 1);
    }
    const [row] = rowsOf<{ hits: number }>(
      await db.execute(sql`
        insert into rate_limits ("key", hits, reset_at) values (${k}, 1, ${reset})
        on conflict ("key") do update set
          hits = case when rate_limits.reset_at > ${now} then rate_limits.hits + 1 else 1 end,
          reset_at = case when rate_limits.reset_at > ${now} then rate_limits.reset_at else excluded.reset_at end
        returning hits`),
    );
    if (Math.random() < 0.01) void db.execute(sql`delete from rate_limits where reset_at < ${now}`).catch(() => {});
    return Number(row?.hits ?? 1);
  } catch {
    return memoryHit(key, windowMs, now.getTime()).hits;
  }
}

/** Throws RateLimitError when `key` already has `limit` hits in its window. */
export async function assertUnderLimit(key: string, limit: number, _windowMs?: number) {
  const entry = await peek(key);
  if (entry && entry.hits >= limit) throw new RateLimitError((entry.resetAt - Date.now()) / 1000);
}

/** Counts this request and throws once the limit is exceeded. */
export async function rateLimit(key: string, limit: number, windowMs: number) {
  await assertUnderLimit(key, limit, windowMs);
  await recordHit(key, windowMs);
}

/** Clears a counter (e.g. after a successful sign-in). */
export async function clearLimit(key: string) {
  try {
    await db.execute(sql`delete from rate_limits where ${sql.identifier("key")} = ${digest(key)}`);
  } catch {
    /* ignore */
  }
  memory.delete(key);
}
