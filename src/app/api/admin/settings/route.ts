import { NextResponse } from "next/server";
import { ApiError, assertOwner, auth, jsonError, readJson } from "@/lib/api-helpers";
import { getPlatform, updatePlatform } from "@/lib/platform";
import { parseMoneyToCents } from "@/lib/format";
import { USSD_TEMPLATE_RE, normaliseRwPhone } from "@/lib/ussd";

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
  /** Pay for plans by MoMo USSD. Empty strings clear a field. */
  momo?: { payCode?: string; phone?: string; name?: string; usdRate?: number | string; payUssd?: string; phoneUssd?: string };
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

    if (body.momo) {
      const m = body.momo;
      const text = (v: string | undefined) => (v === undefined ? undefined : String(v).trim());
      const code = text(m.payCode);
      if (code !== undefined) {
        if (code && !/^\d{4,12}$/.test(code)) throw new ApiError("The MoMo Pay code is 4 to 12 digits, e.g. 123456.", 422, "validation");
        patch.momoPayCode = code || null;
      }
      const phone = text(m.phone);
      if (phone !== undefined) {
        const normal = phone ? normaliseRwPhone(phone) : null;
        if (phone && !normal) throw new ApiError("Enter a Rwandan MoMo number, e.g. 0788123456.", 422, "validation");
        patch.momoPhone = normal;
      }
      const name = text(m.name);
      if (name !== undefined) {
        if (name.length > 80) throw new ApiError("The MoMo account name is too long (80 characters at most).", 422, "validation");
        patch.momoName = name || null;
      }
      if (m.usdRate !== undefined && String(m.usdRate).trim() !== "") {
        const rate = Math.round(Number(String(m.usdRate).replace(/,/g, "")));
        if (!Number.isFinite(rate) || rate < 100 || rate > 100_000) throw new ApiError("Enter how many RWF make 1 USD (between 100 and 100,000).", 422, "validation");
        patch.momoUsdRate = rate;
      }
      for (const [key, field, needs] of [["payUssd", "momoPayUssd", "{code}"], ["phoneUssd", "momoPhoneUssd", "{phone}"]] as const) {
        const value = text(m[key]);
        if (value === undefined) continue;
        if (value && (!USSD_TEMPLATE_RE.test(value) || !value.includes(needs) || !value.startsWith("*") || !value.endsWith("#"))) {
          throw new ApiError(`The dial code must start with *, end with # and contain ${needs}, e.g. ${key === "payUssd" ? "*182*8*1*{code}#" : "*182*1*1*{phone}#"}.`, 422, "validation");
        }
        patch[field] = value || null;
      }
    }

    if (!Object.keys(patch).length) throw new ApiError("Nothing to update.", 422, "validation");
    return NextResponse.json({ ok: true, ...(await updatePlatform(patch)) });
  } catch (error) {
    return jsonError(error);
  }
}
