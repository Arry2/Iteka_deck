import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { organizations, settings } from "@/db/schema";
import { withTransaction } from "@/db/crud";
import {
  ApiError,
  EMAIL_RE,
  auth,
  boundedInt,
  jsonError,
  logActivity,
  optionalString,
  readJson,
  requireManager,
  requireOrg,
  requireString,
} from "@/lib/api-helpers";
import { CURRENCIES } from "@/lib/format";

export const dynamic = "force-dynamic";

type Body = {
  companyName?: string;
  currency?: string;
  taxRateBp?: number | string;
  lowStockThreshold?: number | string;
  address?: string;
  phone?: string;
  email?: string;
  taxId?: string;
  invoiceNote?: string;
};

export async function GET() {
  try {
    const session = await auth();
    const { orgId } = requireOrg(session);
    const [row] = await db.select().from(settings).where(eq(settings.organizationId, orgId)).limit(1);
    return NextResponse.json({
      settings: {
        companyName: row?.companyName ?? session.org.name,
        currency: row?.currency ?? session.org.currency,
        taxRateBp: row?.taxRate ?? 0,
        lowStockThreshold: row?.lowStockThreshold ?? 10,
        address: row?.address ?? "",
        phone: row?.phone ?? "",
        email: row?.email ?? "",
        taxId: row?.taxId ?? "",
        invoiceNote: row?.invoiceNote ?? "",
      },
    });
  } catch (error) {
    return jsonError(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await auth();
    const { orgId } = requireManager(session);
    const body = await readJson<Body>(request);
    const companyName = requireString(body.companyName, "Company name", 160);
    const currency = (CURRENCIES as readonly string[]).includes(String(body.currency))
      ? String(body.currency)
      : session.org.currency;
    const taxRate = boundedInt(body.taxRateBp, { max: 5000, fallback: 0 });
    const lowStockThreshold = boundedInt(body.lowStockThreshold, { max: 1_000_000, fallback: 10 });
    const email = optionalString(body.email, 200)?.toLowerCase() ?? null;
    if (email && !EMAIL_RE.test(email)) throw new ApiError("Enter a valid business email.", 422, "validation");
    const details = {
      address: optionalString(body.address, 500),
      phone: optionalString(body.phone, 40),
      email,
      taxId: optionalString(body.taxId, 60),
      invoiceNote: optionalString(body.invoiceNote, 1000),
    };

    await withTransaction(async (tx) => {
      const [existing] = await tx.select({ id: settings.id }).from(settings).where(eq(settings.organizationId, orgId)).limit(1);
      const values = { companyName, currency, taxRate, lowStockThreshold, ...details, updatedAt: new Date() };
      if (existing) {
        await tx.update(settings).set(values).where(eq(settings.id, existing.id));
      } else {
        await tx.insert(settings).values({ organizationId: orgId, ...values });
      }
      // The organisation record is what the sidebar, switcher and money formatting read.
      await tx.update(organizations).set({ name: companyName, currency }).where(eq(organizations.id, orgId));
    });

    await logActivity(orgId, session.user.id, session.user.name, "updated", "settings", "Workspace settings saved");
    return NextResponse.json({ settings: { companyName, currency, taxRateBp: taxRate, lowStockThreshold, ...details } });
  } catch (error) {
    return jsonError(error);
  }
}
