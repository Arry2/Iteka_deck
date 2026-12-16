import "server-only";

/**
 * Turns database ids into unguessable codes for page links, e.g.
 * /invoice/12 → /invoice/s_Xk3v9QpT2mWc7rLb8nZy4A. Each code is the id encrypted
 * with a key derived from AUTH_SECRET (AES, one block), so it can't be guessed,
 * counted up, or turned back into the id without the server's secret.
 *
 * This hides how many sales or invoices a company has and stops anyone walking
 * through ids — the pages still check that the viewer may see the record.
 */
import { createCipheriv, createDecipheriv, createHash } from "node:crypto";

export type IdKind = "sale" | "invoice" | "receipt";
const TAG: Record<IdKind, number> = { sale: 0x53, invoice: 0x49, receipt: 0x52 };
const PREFIX: Record<IdKind, string> = { sale: "s_", invoice: "i_", receipt: "r_" };
const MAGIC = 0x1d;

function key() {
  const secret = process.env.AUTH_SECRET?.trim() || "itekadeck-development-only-secret";
  return createHash("sha256").update(`itekadeck:opaque-ids:v1:${secret}`).digest();
}

/** id → code. */
export function encodeId(kind: IdKind, id: number): string {
  const block = Buffer.alloc(16);
  block[0] = MAGIC;
  block[1] = TAG[kind];
  block.writeUInt32BE(id >>> 0, 2);
  // Bytes 6–15 stay zero and are checked on the way back: a typo or a forged code fails.
  const cipher = createCipheriv("aes-256-ecb", key(), null);
  cipher.setAutoPadding(false);
  return PREFIX[kind] + Buffer.concat([cipher.update(block), cipher.final()]).toString("base64url");
}

/** code → id, or null if it isn't a valid code of that kind. */
export function decodeId(kind: IdKind, code: string): number | null {
  if (typeof code !== "string" || !code.startsWith(PREFIX[kind])) return null;
  const raw = Buffer.from(code.slice(PREFIX[kind].length), "base64url");
  if (raw.length !== 16) return null;
  try {
    const decipher = createDecipheriv("aes-256-ecb", key(), null);
    decipher.setAutoPadding(false);
    const block = Buffer.concat([decipher.update(raw), decipher.final()]);
    if (block[0] !== MAGIC || block[1] !== TAG[kind] || block.subarray(6).some((b) => b !== 0)) return null;
    const id = block.readUInt32BE(2);
    return id > 0 ? id : null;
  } catch {
    return null;
  }
}
