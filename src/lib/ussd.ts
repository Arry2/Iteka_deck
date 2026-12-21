/**
 * MoMo USSD dial strings (*182*…#). Safe for client and server.
 * Templates use {code}, {phone} and optional {amount} (whole RWF).
 */
export const USSD_TEMPLATE_RE = /^[*#0-9{}a-z]{4,60}$/;

export function fillUssd(template: string, values: { code?: string | null; phone?: string | null; amount?: number | null }) {
  return template
    .replace(/\{code\}/g, values.code ?? "")
    .replace(/\{phone\}/g, (values.phone ?? "").replace(/\D/g, ""))
    .replace(/\{amount\}/g, values.amount != null ? String(Math.round(values.amount)) : "");
}

/** tel: link a phone can dial directly; "#" must be escaped as %23. */
export function ussdHref(code: string) {
  return `tel:${code.replace(/#/g, "%23")}`;
}

/** Whole RWF to send for a USD amount in cents, rounded up to the next 50 RWF. */
export function rwfFor(usdCents: number, rate: number) {
  return Math.ceil(((usdCents / 100) * rate) / 50) * 50;
}

/** Rwanda MoMo numbers: 078/079 (MTN) or 072/073 (Airtel), with or without +250. */
export function normaliseRwPhone(raw: string): string | null {
  const d = raw.replace(/\D/g, "");
  const local = d.startsWith("250") && d.length === 12 ? `0${d.slice(3)}` : d;
  return /^07[2389]\d{7}$/.test(local) ? local : null;
}
