import { NextResponse } from "next/server";
import { ApiError, assertOwner, auth, jsonError, readJson } from "@/lib/api-helpers";
import { getPlatform, updatePlatform } from "@/lib/platform";
import { parseMoneyToCents } from "@/lib/format";

export const dynamic = "force-dynamic";

/** Platform owner: support contact and plan prices. */
export async function GET() {
  try {
    assertOwner(await auth());
    return NextResponse.json(await getPlatform());
  } catch (error) {
    return jsonError(error);
  }
}

type Body = {
  supportPhone?: string;
  supportEmail?: string;
  prices?: Partial<Record<"pro" | "business", { monthly?: number | string; yearly?: number | string }>>;
};

export async function PATCH(request: Request) {
  try {
    assertOwner(await auth());
    const body = await readJson<Body>(request);
    const patch: Parameters<typeof updatePlatform>[0] = {};

    if (body.supportPhone !== undefined) {
      const phone = String(body.supportPhone).trim();
      if (!/^\+?[\d\s().-]{7,20}$/.test(phone)) throw new ApiError("Enter a valid support phone, e.g. 0785193454.", 422, "validation");
      patch.supportPhone = phone;
    }
    if (body.supportEmail !== undefined) {
      const email = String(body.supportEmail).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new ApiError("Enter a valid support email.", 422, "validation");
      patch.supportEmail = email;
    }

    const price = (value: number | string | undefined, label: string) => {
      if (value === undefined || value === "") return undefined;
      const cents = parseMoneyToCents(String(value));
      if (!Number.isFinite(cents) || cents < 100 || cents > 10_000_000) throw new ApiError(`${label} must be between $1 and $100,000.`, 422, "validation");
      return cents;
    };
    const p = body.prices ?? {};
    const set = (key: keyof typeof patch, value: number | undefined) => {
      if (value !== undefined) (patch as Record<string, unknown>)[key] = value;
    };
    set("proMonthlyCents", price(p.pro?.monthly, "Pro monthly price"));
    set("proYearlyCents", price(p.pro?.yearly, "Pro yearly price"));
    set("businessMonthlyCents", price(p.business?.monthly, "Business monthly price"));
    set("businessYearlyCents", price(p.business?.yearly, "Business yearly price"));

    if (!Object.keys(patch).length) throw new ApiError("Nothing to update.", 422, "validation");
    return NextResponse.json({ ok: true, ...(await updatePlatform(patch)) });
  } catch (error) {
    return jsonError(error);
  }
}
