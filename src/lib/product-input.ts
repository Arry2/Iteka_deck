import "server-only";

import { parseSaleFields } from "@/lib/pricing";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";
import type { Executor } from "@/db/crud";
import { ApiError, boundedInt, optionalString, parseMoney, requireString } from "@/lib/api-helpers";

export type ProductBody = {
  sku?: string;
  /** Leave out to keep the saved one; "" clears it. */
  barcode?: string | null;
  name?: string;
  category?: string;
  description?: string;
  unit?: string;
  cost?: string | number;
  price?: string | number;
  stockQty?: string | number;
  reorderLevel?: string | number;
  status?: string;
  shopPublished?: boolean;
  salePrice?: string | number | null;
  saleEndsAt?: string | null;
  /** RRA tax band: A exempt · B standard VAT · C zero-rated · D not subject to VAT */
  taxType?: string;
};

const MAX_CENTS = 100_000_000;

/** Validates a product form. Shared by create and update. */
export function parseProductInput(body: ProductBody) {
  const name = requireString(body.name, "Product name", 180);
  const sku = requireString(body.sku, "SKU", 40).toUpperCase().replace(/\s+/g, "-");
  if (!/^[A-Z0-9][A-Z0-9._/-]*$/.test(sku)) {
    throw new ApiError("SKU may only contain letters, numbers, dots, dashes, slashes and underscores.", 422, "validation");
  }
  const costCents = parseMoney(body.cost);
  const priceCents = parseMoney(body.price);
  if (priceCents <= 0) throw new ApiError("Selling price must be greater than zero.", 422, "validation");
  if (priceCents > MAX_CENTS || costCents > MAX_CENTS) {
    throw new ApiError("Prices above 1,000,000 are not supported.", 422, "validation");
  }
  if (priceCents < costCents) throw new ApiError("Selling price cannot be below cost price.", 422, "validation");

  let barcode: string | null | undefined;
  if (body.barcode !== undefined) {
    const raw = String(body.barcode ?? "").trim();
    if (!raw) barcode = null;
    else if (!/^[A-Za-z0-9._\-/+ ]{3,64}$/.test(raw)) throw new ApiError("A barcode is 3 to 64 letters or digits (scan it to fill it in).", 422, "validation");
    else barcode = raw.replace(/\s+/g, "");
  }
  return {
    sku,
    ...(barcode === undefined ? {} : { barcode }),
    name,
    category: optionalString(body.category, 80) ?? "General",
    description: optionalString(body.description, 1000),
    unit: optionalString(body.unit, 20) ?? "pcs",
    costCents,
    priceCents,
    stockQty: boundedInt(body.stockQty, { max: 100_000_000 }),
    reorderLevel: boundedInt(body.reorderLevel, { max: 100_000_000, fallback: 5 }),
    status: body.status === "archived" ? "archived" : "active",
    taxType: ["A", "B", "C", "D"].includes(String(body.taxType ?? "").toUpperCase()) ? String(body.taxType).toUpperCase() : "B",
    // Only touched when the form sends it, so other edits never unlist a product.
    ...(body.shopPublished !== undefined ? { shopPublished: Boolean(body.shopPublished) } : {}),
    ...parseSaleFields(body, priceCents, "online"),
  };
}

/** SKUs are unique per organisation. */
export async function assertSkuAvailable(orgId: number, sku: string, exceptId?: number, exec: Executor = db) {
  const conditions = [eq(products.organizationId, orgId), eq(products.sku, sku)];
  if (exceptId) conditions.push(ne(products.id, exceptId));
  const [dupe] = await exec.select({ id: products.id }).from(products).where(and(...conditions)).limit(1);
  if (dupe) throw new ApiError(`SKU ${sku} is already used by another product.`, 409, "conflict");
}

/** Barcodes are unique per organisation. */
export async function assertBarcodeAvailable(orgId: number, barcode: string | null | undefined, exceptId?: number, exec: Executor = db) {
  if (!barcode) return;
  const conditions = [eq(products.organizationId, orgId), eq(products.barcode, barcode)];
  if (exceptId) conditions.push(ne(products.id, exceptId));
  const [dupe] = await exec.select({ id: products.id, name: products.name }).from(products).where(and(...conditions)).limit(1);
  if (dupe) throw new ApiError(`Barcode ${barcode} is already on ${dupe.name}.`, 409, "conflict");
}
