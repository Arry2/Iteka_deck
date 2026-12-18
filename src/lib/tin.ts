/**
 * Rwanda Taxpayer Identification Number (TIN): 9 digits. Spaces and dashes
 * typed by people are ignored. Used on customers, sales and tax receipts.
 */
export const TIN_HINT = "A Rwanda TIN has 9 digits.";

/** "" / null → null (no TIN); a valid TIN → its 9 digits; anything else → false. */
export function normaliseTin(raw: unknown): string | null | false {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const digits = s.replace(/[\s-]/g, "");
  return /^\d{9}$/.test(digits) ? digits : false;
}
