import "server-only";

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Encrypts small secrets (2FA seeds) at rest with AES-256-GCM, keyed from
 * AUTH_SECRET. Without AUTH_SECRET values are stored with a `plain:` prefix —
 * acceptable in development; the platform admin checklist flags it in
 * production. Changing AUTH_SECRET makes existing 2FA secrets unreadable, so
 * users would need their recovery codes.
 */
function key() {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret || secret.length < 32) return null;
  return createHash("sha256").update(secret).digest();
}

export function authSecretConfigured() {
  return key() !== null;
}

export function sealSecret(value: string) {
  const k = key();
  if (!k) return `plain:${value}`;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  const body = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${body.toString("base64")}`;
}

/** Returns null when the value can't be decrypted (missing / changed key). */
export function openSecret(sealed: string | null | undefined) {
  if (!sealed) return null;
  if (sealed.startsWith("plain:")) return sealed.slice(6);
  const [version, iv, tag, body] = sealed.split(":");
  const k = key();
  if (version !== "v1" || !k || !iv || !tag || !body) return null;
  try {
    const decipher = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
