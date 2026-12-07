import { readFileSync } from "node:fs";

/**
 * Encryption in transit between the app and the database.
 *
 *   DATABASE_SSL=verify   TLS + certificate check (default for remote hosts)
 *   DATABASE_SSL=require  TLS without certificate check
 *   DATABASE_SSL=off      plain TCP (default for localhost / 127.0.0.1)
 *   DATABASE_SSL_CA       CA certificate: a file path, or the PEM text itself
 *                         (paste the whole "-----BEGIN CERTIFICATE-----…" block —
 *                         handy on Vercel where you can't upload files)
 *
 * Supabase signs its database certificates with its own CA. Without
 * DATABASE_SSL_CA a Supabase connection is still encrypted (require), and the
 * admin checklist reminds you to add the CA so the certificate is verified too.
 */
export type DbTlsMode = "off" | "require" | "verify";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", ""]);

export function databaseHost(url = process.env.DATABASE_URL ?? "") {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

export const isSupabaseHost = (host = databaseHost()) => /(^|\.)supabase\.(co|com)$/i.test(host);

function urlSslMode(): string | null {
  try {
    return new URL(process.env.DATABASE_URL ?? "").searchParams.get("sslmode");
  } catch {
    return null;
  }
}

export function dbCaCertificate(): string | undefined {
  const raw = process.env.DATABASE_SSL_CA?.trim();
  if (!raw) return undefined;
  if (raw.includes("-----BEGIN")) return raw.replace(/\\n/g, "\n");
  return readFileSync(raw, "utf8");
}

export function dbTlsMode(): DbTlsMode {
  const raw = (process.env.DATABASE_SSL ?? "").trim().toLowerCase();
  if (raw === "off" || raw === "false" || raw === "disable") return "off";
  if (raw === "require" || raw === "no-verify") return "require";
  if (raw === "verify" || raw === "true" || raw === "verify-full") return "verify";
  if (urlSslMode() === "disable") return "off";
  if (LOCAL_HOSTS.has(databaseHost())) return "off";
  if (isSupabaseHost() && !process.env.DATABASE_SSL_CA?.trim()) return "require";
  return "verify";
}

/** Options for both `pg` and `mysql2` (`ssl` field), or undefined for plain TCP. */
export function dbTlsOptions() {
  const mode = dbTlsMode();
  if (mode === "off") return undefined;
  const ca = dbCaCertificate();
  return {
    rejectUnauthorized: mode === "verify",
    minVersion: "TLSv1.2" as const,
    ...(ca ? { ca } : {}),
  };
}

/**
 * Removes libpq SSL parameters from a Postgres URL so DATABASE_SSL decides
 * (node-postgres would otherwise turn `sslmode=require` into full verification
 * against the system CAs, which fails for Supabase's private CA).
 */
export function stripSslParams(url: string) {
  try {
    const parsed = new URL(url);
    for (const key of ["sslmode", "sslrootcert", "sslcert", "sslkey", "ssl", "uselibpqcompat", "pgbouncer"]) {
      parsed.searchParams.delete(key);
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

/** True for connection poolers in transaction mode (Supabase port 6543, PgBouncer). */
export function isTransactionPooler(url = process.env.DATABASE_URL ?? "") {
  if (process.env.DATABASE_POOLER === "transaction") return true;
  if (process.env.DATABASE_POOLER === "session") return false;
  try {
    const parsed = new URL(url);
    return parsed.port === "6543" || parsed.searchParams.get("pgbouncer") === "true";
  } catch {
    return false;
  }
}
