import "server-only";

import { ApiError, EMAIL_RE, optionalString, requireString } from "@/lib/api-helpers";
import { normaliseTin, TIN_HINT } from "@/lib/tin";

export type CustomerBody = {
  name?: string;
  email?: string;
  phone?: string;
  /** Rwanda TIN; leave out to keep the saved one. */
  tin?: string | null;
  company?: string;
  address?: string;
  tier?: string;
  notes?: string;
};

export const CUSTOMER_TIERS = ["lead", "regular", "vip"] as const;

/** Validates a customer form. Shared by create and update. */
export function parseCustomerInput(body: CustomerBody) {
  const name = requireString(body.name, "Customer name", 160);
  const email = optionalString(body.email, 200)?.toLowerCase() ?? null;
  if (email && !EMAIL_RE.test(email)) throw new ApiError("Enter a valid email address.", 422, "validation");
  const tier = (CUSTOMER_TIERS as readonly string[]).includes(String(body.tier)) ? String(body.tier) : "regular";
  const tin = body.tin === undefined ? undefined : normaliseTin(body.tin);
  if (tin === false) throw new ApiError(`Check the TIN. ${TIN_HINT}`, 422, "validation");
  return {
    ...(tin === undefined ? {} : { tin }),
    name,
    email,
    phone: optionalString(body.phone, 40),
    company: optionalString(body.company, 160),
    address: optionalString(body.address, 500),
    tier,
    notes: optionalString(body.notes, 1000),
  };
}
