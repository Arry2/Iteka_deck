import { NextResponse } from "next/server";
import { and, eq, min } from "drizzle-orm";
import { db } from "@/db";
import { media, settings } from "@/db/schema";
import { ApiError, auth, jsonError, parseId, requirePermission } from "@/lib/api-helpers";
import { verifyMediaSignature, type MediaOwner } from "@/lib/media";
import type { Permission } from "@/lib/access";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };
const PERMISSION: Record<MediaOwner, Permission> = { product: "products.write", vehicle: "fleet.write", logo: "brand.manage", proof: "sales.write", expense: "expenses.write" };

/** GET ?v=signature — serves the image. Public, but only with a valid signed URL. */
export async function GET(request: Request, { params }: Params) {
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0 || !verifyMediaSignature(id, new URL(request.url).searchParams.get("v"))) {
    return new NextResponse("Not found", { status: 404 });
  }
  const [row] = await db.select({ mime: media.mime, data: media.data }).from(media).where(eq(media.id, id)).limit(1);
  if (!row) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(Buffer.from(row.data, "base64")), {
    headers: {
      "Content-Type": row.mime,
      // The URL changes if the photo changes (new id), so it can be cached forever.
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}

async function load(session: Awaited<ReturnType<typeof auth>>, id: number) {
  const [row] = await db
    .select({ id: media.id, ownerType: media.ownerType, ownerId: media.ownerId, organizationId: media.organizationId })
    .from(media)
    .where(and(eq(media.id, id), eq(media.organizationId, session.org.id)))
    .limit(1);
  if (!row) throw new ApiError("Photo not found.", 404, "not_found");
  const { orgId } = requirePermission(session, PERMISSION[row.ownerType as MediaOwner] ?? "products.write");
  if (orgId !== row.organizationId) throw new ApiError("Photo not found.", 404, "not_found");
  return row;
}

/** PATCH — make this photo the cover (shown first). */
export async function PATCH(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const row = await load(session, parseId((await params).id, "photo id"));
    const [first] = await db
      .select({ value: min(media.sort) })
      .from(media)
      .where(and(eq(media.organizationId, row.organizationId), eq(media.ownerType, row.ownerType), eq(media.ownerId, row.ownerId)));
    await db.update(media).set({ sort: Number(first?.value ?? 0) - 1 }).where(eq(media.id, row.id));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}

export async function DELETE(_request: Request, { params }: Params) {
  try {
    const session = await auth();
    const row = await load(session, parseId((await params).id, "photo id"));
    await db.delete(media).where(eq(media.id, row.id));
    if (row.ownerType === "logo") {
      await db.update(settings).set({ logoMediaId: null }).where(eq(settings.organizationId, row.organizationId));
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return jsonError(error);
  }
}
