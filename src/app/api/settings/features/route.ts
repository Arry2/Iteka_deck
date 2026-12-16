import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { settings } from "@/db/schema";
import { ApiError, auth, jsonError, logActivity, optionalString, readJson, requireManager, requireOrg } from "@/lib/api-helpers";
import { ebmSettings, testVsdc } from "@/lib/tax-receipts";
import { isCurrency } from "@/lib/fx";
import { waDigits } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

type Body = {
  ebmMode?: string;
  ebmVsdcUrl?: string | null;
  ebmBranchId?: string;
  ebmDeviceNo?: string | null;
  whatsappNumber?: string | null;
  whatsappOrdering?: boolean;
  shopCurrencies?: string[] | string | null;
  action?: "test_vsdc";
};

function cleanWhatsapp(raw: unknown): string | null {
  if (!String(raw ?? "").trim()) return null;
  const d = waDigits(raw);
  if (!d) throw new ApiError("Enter the WhatsApp number with its country code, e.g. +250 788 123 456.", 422, "validation");
  return d;
}

function view(row: typeof settings.$inferSelect | undefined) {
  return {
    ebmMode: row?.ebmMode ?? "off",
    ebmVsdcUrl: row?.ebmVsdcUrl ?? "",
    ebmBranchId: row?.ebmBranchId ?? "00",
    ebmDeviceNo: row?.ebmDeviceNo ?? "",
    tin: row?.taxId ?? "",
    whatsappNumber: row?.whatsappNumber ?? "",
    whatsappOrdering: row?.whatsappOrdering ?? false,
    shopCurrencies: (row?.shopCurrencies ?? "").split(",").filter(Boolean),
  };
}

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const [row] = await db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1);
    return NextResponse.json({ features: view(row) });
  } catch (error) {
    return jsonError(error);
  }
}

/** Saves only the fields that are sent. */
export async function PATCH(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const body = await readJson<Body>(request);

    if (body.action === "test_vsdc") {
      const cfg = await ebmSettings(orgId);
      return NextResponse.json(await testVsdc(cfg));
    }

    const patch: Partial<typeof settings.$inferInsert> = {};
    if (body.ebmMode !== undefined) {
      if (!["off", "training", "live"].includes(String(body.ebmMode))) throw new ApiError("Choose off, training or live.", 422, "validation");
      patch.ebmMode = String(body.ebmMode);
    }
    if (body.ebmVsdcUrl !== undefined) {
      const url = optionalString(body.ebmVsdcUrl, 300);
      if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw new ApiError("The VSDC address must start with http:// or https://", 422, "validation");
      patch.ebmVsdcUrl = url;
    }
    if (body.ebmBranchId !== undefined) {
      const b = String(body.ebmBranchId ?? "").trim() || "00";
      if (!/^[0-9A-Za-z]{1,10}$/.test(b)) throw new ApiError("The branch id is letters and numbers only, e.g. 00.", 422, "validation");
      patch.ebmBranchId = b;
    }
    if (body.ebmDeviceNo !== undefined) patch.ebmDeviceNo = optionalString(body.ebmDeviceNo, 60);
    if (body.whatsappNumber !== undefined) patch.whatsappNumber = cleanWhatsapp(body.whatsappNumber);
    if (body.whatsappOrdering !== undefined) patch.whatsappOrdering = Boolean(body.whatsappOrdering);
    if (body.shopCurrencies !== undefined) {
      const list = (Array.isArray(body.shopCurrencies) ? body.shopCurrencies : String(body.shopCurrencies ?? "").split(","))
        .map((c) => String(c).trim().toUpperCase())
        .filter((c) => isCurrency(c) && c !== session.org.currency);
      patch.shopCurrencies = [...new Set(list)].slice(0, 6).join(",") || null;
    }

    const [existing] = await db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1);
    const next = { ...existing, ...patch };
    if (patch.ebmMode === "live" || (next.ebmMode === "live" && Object.keys(patch).some((k) => k.startsWith("ebm")))) {
      if (!next.taxId || !next.ebmVsdcUrl || !next.ebmDeviceNo) {
        throw new ApiError("Live tax receipts need your TIN (Company details), the VSDC address and the device number.", 422, "validation");
      }
    }
    if (patch.whatsappOrdering && !next.whatsappNumber) throw new ApiError("Add the WhatsApp number customers should order on.", 422, "validation");

    if (existing) await db.update(settings).set({ ...patch, updatedAt: new Date() }).where(eq(settings.id, existing.id));
    else await db.insert(settings).values({ organizationId: orgId, companyName: session.org.name, currency: session.org.currency, ...patch });
    await logActivity(orgId, session.user.id, session.user.name, "updated", "settings", `Updated ${Object.keys(patch).join(", ")}`);
    const [row] = await db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1);
    return NextResponse.json({ features: view(row) });
  } catch (error) {
    return jsonError(error);
  }
}
