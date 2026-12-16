/**
 * WhatsApp chat links (wa.me). They open WhatsApp with a message already
 * typed, to the company's number — no WhatsApp Business API account, approval
 * or per-message charge needed. Used on the website (order on WhatsApp, ask
 * about a product) and in the dashboard (message a customer).
 */

/** International number, digits only ("0788 123 456" in Rwanda → "250788123456"); null when not a valid number. */
export function waDigits(raw: unknown): string | null {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10 && d.startsWith("07")) d = `250${d.slice(1)}`;
  if (d.length === 9 && d.startsWith("7")) d = `250${d}`;
  return d.length >= 10 && d.length <= 15 ? d : null;
}

/** A link that opens a WhatsApp chat with `number`, with `text` ready to send. */
export function waLink(number: string, text: string) {
  return `https://wa.me/${number}?text=${encodeURIComponent(text)}`;
}
