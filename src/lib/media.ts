import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { media } from "@/db/schema";
import { ApiError } from "@/lib/api-helpers";

/**
 * Photos are stored in the database (base64), so the same build works on
 * Vercel + Supabase, a VPS or a laptop with XAMPP — no storage service.
 * The browser shrinks images before upload; the server checks the real file
 * type from its bytes and serves them from signed, cache-friendly URLs.
 */

export const MEDIA_LIMITS = { product: 6, vehicle: 6, logo: 1, proof: 1, expense: 1 } as const;
export type MediaOwner = keyof typeof MEDIA_LIMITS;
export const MAX_IMAGE_BYTES = 1_500_000;

/** Detect the image type from its first bytes — never trust the file name or header. */
export function sniffImage(buf: Buffer): "image/jpeg" | "image/png" | "image/webp" | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length > 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  return null;
}

export function decodeDataUrl(dataUrl: unknown) {
  const text = String(dataUrl ?? "");
  const match = text.match(/^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) throw new ApiError("Upload a JPEG, PNG or WebP photo.", 422, "validation");
  const buf = Buffer.from(match[1], "base64");
  if (buf.length > MAX_IMAGE_BYTES) throw new ApiError("That photo is too large (max 1.5 MB after resizing).", 413, "too_large");
  const mime = sniffImage(buf);
  if (!mime) throw new ApiError("That file isn't a valid JPEG, PNG or WebP image.", 422, "validation");
  return { buf, mime };
}

function secret() {
  return process.env.AUTH_SECRET?.trim() || "itekadeck-dev-media-signing-key";
}
function signature(id: number) {
  return createHmac("sha256", secret()).update(`media:${id}`).digest("base64url").slice(0, 22);
}
export function mediaUrl(id: number | null | undefined) {
  return id ? `/api/media/${id}?v=${signature(id)}` : null;
}
export function verifyMediaSignature(id: number, sig: string | null) {
  const expected = Buffer.from(signature(id));
  const given = Buffer.from(String(sig ?? ""));
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type MediaItem = { id: number; url: string; width: number | null; height: number | null };

/** Photos for many owners at once, without loading the image data. */
export async function mediaFor(orgId: number, ownerType: MediaOwner, ownerIds: number[]) {
  const map = new Map<number, MediaItem[]>();
  if (!ownerIds.length) return map;
  const rows = await db
    .select({ id: media.id, ownerId: media.ownerId, width: media.width, height: media.height })
    .from(media)
    .where(and(eq(media.organizationId, orgId), eq(media.ownerType, ownerType), inArray(media.ownerId, ownerIds)))
    .orderBy(asc(media.sort), asc(media.id));
  for (const row of rows) {
    const list = map.get(row.ownerId) ?? [];
    list.push({ id: row.id, url: mediaUrl(row.id)!, width: row.width, height: row.height });
    map.set(row.ownerId, list);
  }
  return map;
}

export async function deleteMediaFor(orgId: number, ownerType: MediaOwner, ownerId: number) {
  await db.delete(media).where(and(eq(media.organizationId, orgId), eq(media.ownerType, ownerType), eq(media.ownerId, ownerId)));
}
