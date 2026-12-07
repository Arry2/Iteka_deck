/**
 * MTN MoMo Open API markets. Safe to import from client components.
 *
 * In production every country has its own MTN credentials, target
 * environment and wallet currency, so one deployment collects in ONE market
 * (chosen by MTN_MOMO_TARGET_ENV). The sandbox accepts EUR only.
 */
export type MomoMarket = {
  country: string;
  flag: string;
  dialCode: string;
  currency: string;
  targetEnv: string;
};

export const MOMO_MARKETS: readonly MomoMarket[] = [
  { country: "Rwanda", flag: "🇷🇼", dialCode: "250", currency: "RWF", targetEnv: "mtnrwanda" },
  { country: "Uganda", flag: "🇺🇬", dialCode: "256", currency: "UGX", targetEnv: "mtnuganda" },
  { country: "Ghana", flag: "🇬🇭", dialCode: "233", currency: "GHS", targetEnv: "mtnghana" },
  { country: "Zambia", flag: "🇿🇲", dialCode: "260", currency: "ZMW", targetEnv: "mtnzambia" },
  { country: "Cameroon", flag: "🇨🇲", dialCode: "237", currency: "XAF", targetEnv: "mtncameroon" },
  { country: "Côte d'Ivoire", flag: "🇨🇮", dialCode: "225", currency: "XOF", targetEnv: "mtnivorycoast" },
  { country: "Benin", flag: "🇧🇯", dialCode: "229", currency: "XOF", targetEnv: "mtnbenin" },
  { country: "Congo-Brazzaville", flag: "🇨🇬", dialCode: "242", currency: "XAF", targetEnv: "mtncongo" },
  { country: "Guinea", flag: "🇬🇳", dialCode: "224", currency: "GNF", targetEnv: "mtnguineaconakry" },
  { country: "Liberia", flag: "🇱🇷", dialCode: "231", currency: "LRD", targetEnv: "mtnliberia" },
  { country: "Eswatini", flag: "🇸🇿", dialCode: "268", currency: "SZL", targetEnv: "mtnswaziland" },
  { country: "South Sudan", flag: "🇸🇸", dialCode: "211", currency: "SSP", targetEnv: "mtnsouthsudan" },
];

/** Currencies MTN expects without decimals. */
const ZERO_DECIMAL = new Set(["RWF", "UGX", "XAF", "XOF", "GNF"]);

export function marketForTargetEnv(targetEnv: string | undefined | null) {
  const env = (targetEnv ?? "").trim().toLowerCase();
  return MOMO_MARKETS.find((m) => m.targetEnv === env) ?? null;
}

/** What the checkout needs to show and validate mobile-money payments. */
export type MomoOptions = {
  mode: "live" | "sandbox" | "disabled";
  /** Countries the customer may pick (one in live mode). */
  markets: MomoMarket[];
  /** Wallet currency the payment is collected in. */
  currency: string;
  /** Local currency units per 1 USD. */
  usdRate: number;
  /** Why MoMo is disabled, when it is. */
  reason?: string;
};

/**
 * Converts a USD price (cents) into the amount MTN should collect.
 * Rounded UP so a payment never falls short of the plan price.
 */
export function momoAmount(usdCents: number, options: Pick<MomoOptions, "currency" | "usdRate">) {
  const units = (usdCents / 100) * options.usdRate;
  const zero = ZERO_DECIMAL.has(options.currency);
  const value = zero ? Math.ceil(units) : Math.ceil(units * 100) / 100;
  const text = zero ? String(value) : value.toFixed(2);
  let display: string;
  try {
    display = new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: options.currency,
      maximumFractionDigits: zero ? 0 : 2,
      minimumFractionDigits: zero ? 0 : 2,
    }).format(value);
  } catch {
    display = `${options.currency} ${text}`;
  }
  return { value, text, display };
}
