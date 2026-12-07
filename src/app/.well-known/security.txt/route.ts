/** RFC 9116 — tells security researchers how to report a vulnerability. SECURITY_CONTACT, or else the Itekadeck support email. */
import { getPlatform } from "@/lib/platform";
export const dynamic = "force-dynamic";

export async function GET() {
  const contact = process.env.SECURITY_CONTACT?.trim() || (await getPlatform()).support.email;
  const expires = new Date(Date.now() + 180 * 86400000).toISOString();
  const lines = [
    `Contact: ${/^(mailto:|https:)/.test(contact) ? contact : `mailto:${contact}`}`,
    `Expires: ${expires}`,
    "Preferred-Languages: en, fr, rw",
    process.env.APP_BASE_URL ? `Canonical: ${process.env.APP_BASE_URL.replace(/\/$/, "")}/.well-known/security.txt` : null,
  ].filter(Boolean);
  return new Response(lines.join("\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
}
