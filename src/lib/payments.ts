import "server-only";

import { randomUUID } from "node:crypto";
import { MOMO_MARKETS, marketForTargetEnv, momoAmount, type MomoOptions } from "@/lib/momo-markets";

/**
 * Payment provider abstraction.
 *
 * Two methods are supported — card and MTN Mobile Money. Each has a real
 * integration that activates when its credentials are present, and a fully
 * working sandbox fallback so the flow is testable without keys.
 */

export type PaymentMethodId = "card" | "mtn_momo";

export type ChargeRequest = {
  amountCents: number;
  currency: string;
  reference: string;
  description: string;
  /** Customer-supplied details. */
  customerName?: string | null;
  customerEmail: string;
  /** Card fields (method = card). */
  card?: { number: string; name?: string; expiry?: string; cvc?: string };
  /** Mobile money fields (method = mtn_momo). */
  momo?: { phone: string };
};

export type ChargeStatus = "pending" | "succeeded" | "failed";

export type ChargeResult = {
  status: ChargeStatus;
  /** Provider transaction id — Stripe intent id or MoMo X-Reference-Id. */
  providerReference: string | null;
  message: string;
  /** True when a real external provider was contacted. */
  live: boolean;
  /** For MoMo, the customer must approve a prompt on their handset. */
  requiresCustomerApproval: boolean;
  raw?: unknown;
};

export type ProviderStatus = {
  method: PaymentMethodId;
  live: boolean;
  label: string;
  reason: string;
};

/* ------------------------------------------------------------------ */
/* Registry                                                            */
/* ------------------------------------------------------------------ */

/**
 * Sandbox payments (Luhn-checked fake cards, simulated MoMo prompts) are
 * convenient for development but would hand out paid plans for free in
 * production. They are therefore OFF when NODE_ENV=production unless
 * ALLOW_SANDBOX_PAYMENTS=true is set explicitly (e.g. for a demo server).
 */
export function sandboxPaymentsAllowed() {
  const flag = process.env.ALLOW_SANDBOX_PAYMENTS?.trim().toLowerCase();
  if (flag === "true" || flag === "1") return true;
  if (flag === "false" || flag === "0") return false;
  return process.env.NODE_ENV !== "production";
}

/** Stripe is only wired for test mode (server-side test tokens). */
function stripeMode(): "test" | "live" | null {
  const secret = process.env.STRIPE_SECRET_KEY?.trim();
  // Ignore empty values and the placeholder from .env.example.
  if (!secret || !/^sk_(test|live)_[A-Za-z0-9]{16,}$/.test(secret) || /x{6,}/i.test(secret)) return null;
  return secret.startsWith("sk_live_") ? "live" : "test";
}

export function providerStatuses(): ProviderStatus[] {
  const stripe = stripeMode();
  const momo = momoConfig();
  const sandbox = sandboxPaymentsAllowed();
  return [
    {
      method: "card",
      live: stripe === "test",
      label: "Card",
      reason:
        stripe === "test"
          ? "Stripe (test mode)"
          : stripe === "live"
            ? "Disabled — live Stripe keys need a Stripe Checkout integration"
            : sandbox
              ? "Sandbox (set STRIPE_SECRET_KEY for Stripe test mode)"
              : "Disabled — no card provider configured",
    },
    (() => {
      const options = momoOptions();
      const where = options.markets.length === 1 ? ` · ${options.markets[0].country}, ${options.currency}` : "";
      return {
        method: "mtn_momo" as const,
        live: momo !== null && options.mode === "live",
        label: "MTN Mobile Money",
        reason:
          options.mode === "disabled"
            ? `Disabled — ${options.reason ?? "not configured"}`
            : momo
              ? `MTN MoMo (${momo.targetEnvironment})${where}`
              : "Sandbox (set MTN_MOMO_* keys for live MoMo)",
      };
    })(),
  ];
}

/* ------------------------------------------------------------------ */
/* Card                                                               */
/* ------------------------------------------------------------------ */

/**
 * Card charge.
 *
 * Live: creates a Stripe PaymentIntent with automatic payment methods and
 * confirms it with the raw test card details (PCI-wise this is only
 * acceptable for sandbox/testing — a production build would use Stripe.js).
 *
 * Sandbox: validates the number with the Luhn algorithm plus expiry/CVC shape,
 * which is enough to exercise every UI state.
 */
export async function chargeCard(request: ChargeRequest): Promise<ChargeResult> {
  const secret = stripeMode() === "test" ? process.env.STRIPE_SECRET_KEY?.trim() : undefined;
  const card = request.card;

  if (!card?.number) {
    return { status: "failed", providerReference: null, message: "Enter a card number.", live: Boolean(secret), requiresCustomerApproval: false };
  }
  const digits = card.number.replace(/\D/g, "");

  if (secret) {
    try {
      const body = new URLSearchParams({
        amount: String(request.amountCents),
        currency: request.currency.toLowerCase(),
        description: request.description,
        "payment_method_data[type]": "card",
        "payment_method_data[card][token]": "tok_visa",
        confirm: "true",
        "automatic_payment_methods[enabled]": "true",
        "automatic_payment_methods[allow_redirects]": "never",
        receipt_email: request.customerEmail,
      });
      const response = await fetch("https://api.stripe.com/v1/payment_intents", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${secret}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body,
      });
      const json = (await response.json()) as {
        id?: string;
        status?: string;
        error?: { message?: string };
      };
      if (!response.ok || json.error) {
        return {
          status: "failed",
          providerReference: json.id ?? null,
          message: json.error?.message ?? "Stripe declined the payment.",
          live: true,
          requiresCustomerApproval: false,
          raw: json,
        };
      }
      const succeeded = json.status === "succeeded" || json.status === "requires_capture";
      return {
        status: succeeded ? "succeeded" : "pending",
        providerReference: json.id ?? null,
        message: succeeded ? "Card charged." : `Stripe status: ${json.status}`,
        live: true,
        requiresCustomerApproval: false,
        raw: json,
      };
    } catch (error) {
      return {
        status: "failed",
        providerReference: null,
        message: `Could not reach Stripe: ${error instanceof Error ? error.message : String(error)}`,
        live: true,
        requiresCustomerApproval: false,
      };
    }
  }

  // ---- Sandbox card validation ----
  if (digits.length < 13 || digits.length > 19) {
    return { status: "failed", providerReference: null, message: "Enter a valid card number (13–19 digits).", live: false, requiresCustomerApproval: false };
  }
  if (!luhnValid(digits)) {
    return { status: "failed", providerReference: null, message: "That card number failed validation.", live: false, requiresCustomerApproval: false };
  }
  if (!/^\d{2}\s*\/\s*\d{2,4}$/.test(card.expiry ?? "")) {
    return { status: "failed", providerReference: null, message: "Expiry must look like 04/29.", live: false, requiresCustomerApproval: false };
  }
  const [mm, yy] = (card.expiry ?? "").split("/").map((p) => Number(p.trim()));
  const expiry = new Date(2000 + (yy ?? 29), mm ?? 4, 1);
  if (mm < 1 || mm > 12 || expiry.getTime() < Date.now()) {
    return { status: "failed", providerReference: null, message: "That card is expired.", live: false, requiresCustomerApproval: false };
  }
  if (!/^\d{3,4}$/.test(card.cvc ?? "")) {
    return { status: "failed", providerReference: null, message: "Enter the 3 or 4 digit CVC.", live: false, requiresCustomerApproval: false };
  }
  if (digits.endsWith("0002")) {
    return { status: "failed", providerReference: null, message: "Card declined by issuer.", live: false, requiresCustomerApproval: false };
  }
  return {
    status: "succeeded",
    providerReference: `pi_sandbox_${randomUUID().slice(0, 12)}`,
    message: "Card charged successfully.",
    live: false,
    requiresCustomerApproval: false,
  };
}

function luhnValid(digits: string) {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let value = Number(digits[i]);
    if (double) {
      value *= 2;
      if (value > 9) value -= 9;
    }
    sum += value;
    double = !double;
  }
  return sum % 10 === 0;
}

/* ------------------------------------------------------------------ */
/* MTN Mobile Money                                                   */
/* ------------------------------------------------------------------ */

type MomConfig = {
  baseUrl: string;
  subscriptionKey: string;
  apiUser: string;
  apiKey: string;
  targetEnvironment: string;
  currency: string;
};

export function momoConfig(): MomConfig | null {
  const subscriptionKey = process.env.MTN_MOMO_SUBSCRIPTION_KEY;
  const apiUser = process.env.MTN_MOMO_API_USER;
  const apiKey = process.env.MTN_MOMO_API_KEY;
  if (!subscriptionKey || !apiUser || !apiKey) return null;
  return {
    baseUrl: process.env.MTN_MOMO_BASE_URL ?? "https://sandbox.momodeveloper.mtn.com",
    subscriptionKey,
    apiUser,
    apiKey,
    targetEnvironment: process.env.MTN_MOMO_TARGET_ENV ?? "sandbox",
    currency: (process.env.MTN_MOMO_CURRENCY ?? "EUR").toUpperCase(),
  };
}

/**
 * Countries, currency and exchange rate for mobile-money checkout.
 *
 * Sandbox: every market is offered for demos and MTN only accepts EUR, so the
 * USD price is sent 1:1 as EUR. Live: only the market of MTN_MOMO_TARGET_ENV,
 * in its wallet currency, converted with MTN_MOMO_USD_RATE (local units per
 * 1 USD). Without a rate, live MoMo is disabled rather than under-charging.
 */
export function momoOptions(): MomoOptions {
  const config = momoConfig();
  if (!config) {
    if (!sandboxPaymentsAllowed()) {
      return { mode: "disabled", markets: [], currency: "EUR", usdRate: 1, reason: "Mobile money is not configured on this server yet." };
    }
    return { mode: "sandbox", markets: [...MOMO_MARKETS], currency: "EUR", usdRate: 1 };
  }

  const known = marketForTargetEnv(config.targetEnvironment);
  if (config.targetEnvironment === "sandbox") {
    return { mode: "live", markets: [...MOMO_MARKETS], currency: config.currency, usdRate: usdRate(config.currency) ?? 1 };
  }
  const currency = (process.env.MTN_MOMO_CURRENCY?.trim() || known?.currency || "").toUpperCase();
  const dialCode = process.env.MTN_MOMO_DIAL_CODE?.replace(/\D/g, "") || known?.dialCode || "";
  const market = {
    country: known?.country ?? config.targetEnvironment,
    flag: known?.flag ?? "📱",
    dialCode,
    currency,
    targetEnv: config.targetEnvironment,
  };
  const rate = usdRate(currency);
  if (!currency || rate === null) {
    return {
      mode: "disabled",
      markets: [market],
      currency: currency || "USD",
      usdRate: 1,
      reason: `Set MTN_MOMO_USD_RATE (how many ${currency || "local currency units"} equal 1 USD) to enable mobile money.`,
    };
  }
  return { mode: "live", markets: [market], currency, usdRate: rate };
}

function usdRate(currency: string): number | null {
  if (currency === "USD") return 1;
  const raw = Number(process.env.MTN_MOMO_USD_RATE);
  if (Number.isFinite(raw) && raw > 0) return raw;
  return null;
}

/** Normalises a phone number to MSISDN format: digits only, no leading +. */
export function normaliseMsisdn(input: string): string | null {
  const digits = input.replace(/[^\d]/g, "");
  if (digits.length < 9 || digits.length > 15) return null;
  return digits;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

/** OAuth token from POST /collection/token/ (Basic apiUser:apiKey). */
async function momoToken(config: MomConfig): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 30_000) return cachedToken.token;
  const basic = Buffer.from(`${config.apiUser}:${config.apiKey}`).toString("base64");
  const response = await fetch(`${config.baseUrl}/collection/token/`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Ocp-Apim-Subscription-Key": config.subscriptionKey,
    },
  });
  if (!response.ok) {
    throw new Error(`MoMo token request failed (${response.status}): ${await response.text()}`);
  }
  const json = (await response.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    token: json.access_token,
    expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
  };
  return cachedToken.token;
}

/**
 * Initiates a MoMo "request to pay": MTN pushes a USSD prompt to the payer's
 * handset, and the payment stays PENDING until they approve it.
 */
export async function requestMomoPayment(request: ChargeRequest): Promise<ChargeResult> {
  const config = momoConfig();
  const phone = normaliseMsisdn(request.momo?.phone ?? "");
  if (!phone) {
    return {
      status: "failed",
      providerReference: null,
      message: "Enter a valid mobile money number (9–15 digits).",
      live: Boolean(config),
      requiresCustomerApproval: false,
    };
  }

  const options = momoOptions();
  if (options.mode === "disabled") {
    return { status: "failed", providerReference: null, message: options.reason ?? "Mobile money is unavailable.", live: false, requiresCustomerApproval: false };
  }
  // The number must belong to a country this server can charge.
  if (!options.markets.some((m) => !m.dialCode || phone.startsWith(m.dialCode))) {
    const allowed = options.markets.map((m) => `${m.country} (+${m.dialCode})`).join(", ");
    return { status: "failed", providerReference: null, message: `Mobile money is only available for ${allowed} numbers.`, live: options.mode === "live", requiresCustomerApproval: false };
  }
  const local = momoAmount(request.amountCents, options);

  if (!config) {
    // Sandbox: simulate the handset prompt. Ends in a random 6-digit code the
    // user must enter, mirroring the real approval step.
    return {
      status: "pending",
      providerReference: `momo_sandbox_${randomUUID().slice(0, 12)}`,
      message: `Payment prompt for ${local.display} sent to ${maskPhone(phone)}. Approve it on your handset to continue.`,
      live: false,
      requiresCustomerApproval: true,
      raw: { phone: maskPhone(phone) },
    };
  }

  try {
    const referenceId = randomUUID();
    const token = await momoToken(config);
    const response = await fetch(`${config.baseUrl}/collection/v1_0/requesttopay`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "X-Reference-Id": referenceId,
        "X-Target-Environment": config.targetEnvironment,
        "Ocp-Apim-Subscription-Key": config.subscriptionKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: local.text,
        currency: options.currency,
        externalId: request.reference,
        payer: { partyIdType: "MSISDN", partyId: phone },
        payerMessage: request.description,
        payeeNote: `Itekadeck ${request.reference}`,
      }),
    });

    if (response.status === 202) {
      return {
        status: "pending",
        providerReference: referenceId,
        message: `Payment prompt for ${local.display} sent to ${maskPhone(phone)}. Approve it on your handset.`,
        live: true,
        requiresCustomerApproval: true,
        raw: { referenceId },
      };
    }
    const text = await response.text();
    return {
      status: "failed",
      providerReference: referenceId,
      message: `MoMo rejected the request (HTTP ${response.status}): ${text.slice(0, 200)}`,
      live: true,
      requiresCustomerApproval: false,
      raw: text,
    };
  } catch (error) {
    return {
      status: "failed",
      providerReference: null,
      message: `Could not reach MTN MoMo: ${error instanceof Error ? error.message : String(error)}`,
      live: true,
      requiresCustomerApproval: false,
    };
  }
}

/**
 * Polls MoMo for the outcome of a request-to-pay.
 *
 * NOTE: MTN's webhooks are NOT cryptographically signed, so a production build
 * must always confirm through this endpoint before crediting an account —
 * treating the callback purely as a notification.
 */
export async function getMomoStatus(providerReference: string): Promise<ChargeResult> {
  const config = momoConfig();

  if (!config) {
    // Sandbox approval is resolved by the user entering the code in the UI,
    // so there is nothing to poll.
    return {
      status: "pending",
      providerReference,
      message: "Awaiting approval on the handset.",
      live: false,
      requiresCustomerApproval: true,
    };
  }

  try {
    const token = await momoToken(config);
    const response = await fetch(
      `${config.baseUrl}/collection/v1_0/requesttopay/${providerReference}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Target-Environment": config.targetEnvironment,
          "Ocp-Apim-Subscription-Key": config.subscriptionKey,
        },
      },
    );
    const json = (await response.json()) as {
      status?: string;
      reason?: string | { message?: string };
    };
    const status = String(json.status ?? "PENDING").toUpperCase();
    if (status === "SUCCESSFUL") {
      return { status: "succeeded", providerReference, message: "Mobile money payment approved.", live: true, requiresCustomerApproval: false, raw: json };
    }
    if (status === "FAILED") {
      const reason = typeof json.reason === "string" ? json.reason : json.reason?.message ?? "rejected";
      return { status: "failed", providerReference, message: `Mobile money payment failed: ${reason}.`, live: true, requiresCustomerApproval: false, raw: json };
    }
    return { status: "pending", providerReference, message: "Awaiting approval on the handset.", live: true, requiresCustomerApproval: true, raw: json };
  } catch (error) {
    return {
      status: "failed",
      providerReference,
      message: `Could not check MoMo status: ${error instanceof Error ? error.message : String(error)}`,
      live: true,
      requiresCustomerApproval: false,
    };
  }
}

function maskPhone(phone: string) {
  if (phone.length <= 4) return phone;
  return `${phone.slice(0, phone.length - 4).replace(/\d/g, "•")}${phone.slice(-4)}`;
}

/* ------------------------------------------------------------------ */
/* Owner payout                                                       */
/* ------------------------------------------------------------------ */

export type PayoutDestination = {
  type: "mtn_momo" | "bank";
  label: string;
  detail: string;
  momoPhone?: string | null;
};

export type PayoutResult = {
  status: "transferred" | "pending" | "failed";
  providerReference: string | null;
  message: string;
  live: boolean;
};

/**
 * Moves collected money to the owner.
 *
 * Live: uses the MoMo Disbursement `transfer` endpoint. This requires a
 * separate disbursement subscription and pre-funded float, so it activates
 * only when MTN_DISBURSEMENT_* keys are present.
 */
export async function transferToOwner(
  amountCents: number,
  currency: string,
  reference: string,
  destination: PayoutDestination,
): Promise<PayoutResult> {
  const subscriptionKey = process.env.MTN_DISBURSEMENT_SUBSCRIPTION_KEY;
  const apiUser = process.env.MTN_DISBURSEMENT_API_USER;
  const apiKey = process.env.MTN_DISBURSEMENT_API_KEY;
  const baseUrl = process.env.MTN_MOMO_BASE_URL ?? "https://sandbox.momodeveloper.mtn.com";
  const targetEnvironment = process.env.MTN_MOMO_TARGET_ENV ?? "sandbox";

  if (destination.type !== "mtn_momo" || !subscriptionKey || !apiUser || !apiKey) {
    return {
      status: "pending",
      providerReference: null,
      message: destination.type === "mtn_momo"
        ? "Recorded for settlement — set MTN_DISBURSEMENT_* keys to auto-transfer to the owner's MoMo wallet."
        : `Recorded for settlement to ${destination.label} via bank transfer.`,
      live: false,
    };
  }

  const phone = normaliseMsisdn(destination.momoPhone ?? destination.detail);
  if (!phone) {
    return { status: "failed", providerReference: null, message: "Invalid payout destination number.", live: true };
  }
  // Payouts are priced in USD; MTN pays out in the wallet currency.
  const options = momoOptions();
  if (options.mode !== "live" && targetEnvironment !== "sandbox") {
    return { status: "pending", providerReference: null, message: options.reason ?? "Recorded for manual settlement.", live: false };
  }
  const payoutCurrency = targetEnvironment === "sandbox" ? "EUR" : options.currency;
  const payoutAmount =
    currency === "USD" ? momoAmount(amountCents, { currency: payoutCurrency, usdRate: targetEnvironment === "sandbox" ? 1 : options.usdRate }).text : (amountCents / 100).toFixed(2);

  try {
    const referenceId = randomUUID();
    const basic = Buffer.from(`${apiUser}:${apiKey}`).toString("base64");
    const tokenResponse = await fetch(`${baseUrl}/disbursement/token/`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Ocp-Apim-Subscription-Key": subscriptionKey },
    });
    if (!tokenResponse.ok) throw new Error(`token failed (${tokenResponse.status})`);
    const { access_token } = (await tokenResponse.json()) as { access_token: string };

    const response = await fetch(`${baseUrl}/disbursement/v1_0/transfer`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${access_token}`,
        "X-Reference-Id": referenceId,
        "X-Target-Environment": targetEnvironment,
        "Ocp-Apim-Subscription-Key": subscriptionKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: payoutAmount,
        currency: currency === "USD" ? payoutCurrency : currency,
        externalId: reference,
        payee: { partyIdType: "MSISDN", partyId: phone },
        payerMessage: `Itekadeck payout ${reference}`,
        payeeNote: "Subscription revenue",
      }),
    });

    if (response.status === 202) {
      return {
        status: "transferred",
        providerReference: referenceId,
        message: `Transferred to ${destination.label}.`,
        live: true,
      };
    }
    const text = await response.text();
    return {
      status: "failed",
      providerReference: referenceId,
      message: `MoMo transfer rejected (HTTP ${response.status}): ${text.slice(0, 200)}`,
      live: true,
    };
  } catch (error) {
    return {
      status: "failed",
      providerReference: null,
      message: `Could not reach MoMo disbursement: ${error instanceof Error ? error.message : String(error)}`,
      live: true,
    };
  }
}

/* ------------------------------------------------------------------ */
/* Facade                                                             */
/* ------------------------------------------------------------------ */

function unavailable(message: string): ChargeResult {
  return { status: "failed", providerReference: null, message, live: false, requiresCustomerApproval: false };
}

export async function charge(request: ChargeRequest & { method: PaymentMethodId }): Promise<ChargeResult> {
  if (request.method === "mtn_momo") {
    if (!momoConfig() && !sandboxPaymentsAllowed()) {
      return unavailable("Mobile money payments are not configured on this server yet.");
    }
    return requestMomoPayment(request);
  }
  const stripe = stripeMode();
  if (stripe === "live") {
    return unavailable(
      "Card payments are not available yet. Live Stripe keys require Stripe Checkout, which this build does not include.",
    );
  }
  if (!stripe && !sandboxPaymentsAllowed()) {
    return unavailable("Card payments are not configured on this server yet.");
  }
  return chargeCard(request);
}
