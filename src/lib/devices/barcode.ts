/**
 * Turning a scanned code into a product. Safe for client and server (used in tests).
 * - Exact match on the product's barcode, then on its SKU (case-insensitive).
 * - Scale labels: EAN-13 starting with 2 ("2" + flag + 5-digit item + 5-digit weight in
 *   grams + check digit). The product's barcode is the first 7 digits, e.g. 2012345.
 */
export function ean13Valid(code: string) {
  if (!/^\d{13}$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const sum = digits.slice(0, 12).reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}

export type ScanMatch<P> = { product: P; quantity: number | null; weighed: boolean } | null;

export function matchScan<P extends { barcode?: string | null; sku: string }>(raw: string, products: P[]): ScanMatch<P> {
  const code = raw.trim().replace(/\s+/g, "");
  if (!code) return null;
  const exact = products.find((p) => p.barcode && p.barcode === code);
  if (exact) return { product: exact, quantity: null, weighed: false };
  const bySku = products.find((p) => p.sku.toLowerCase() === code.toLowerCase());
  if (bySku) return { product: bySku, quantity: null, weighed: false };
  if (code.length === 13 && code.startsWith("2") && ean13Valid(code)) {
    const item = products.find((p) => p.barcode === code.slice(0, 7));
    if (item) {
      const grams = Number(code.slice(7, 12));
      if (grams > 0) return { product: item, quantity: grams, weighed: true };
    }
  }
  return null;
}
