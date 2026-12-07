/**
 * Works out the visitor's IP address from proxy headers.
 *
 * `X-Forwarded-For` is a list that every proxy appends to, and the left-most
 * entry is whatever the *client* claimed — so it can be forged. Configure:
 *
 *   CLIENT_IP_HEADER=cf-connecting-ip   behind Cloudflare (or x-real-ip, fly-client-ip…)
 *   TRUSTED_PROXY_HOPS=1                take the 1st entry from the right of X-Forwarded-For
 *
 * With neither set the left-most entry is used, which is correct behind Caddy
 * or nginx configured as in deploy/ (they overwrite the header) and for local
 * use. Account lockouts are keyed by email as well as IP, so a forged IP can't
 * be used to brute-force a password.
 */
export function ipFromHeaders(h: Headers): string {
  const custom = process.env.CLIENT_IP_HEADER?.trim().toLowerCase();
  if (custom) {
    const value = h.get(custom)?.split(",")[0]?.trim();
    if (value) return value.slice(0, 64);
  }
  // Vercel overwrites this header with the real client address; it can't be forged there.
  if (process.env.VERCEL) {
    const vercel = h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip")?.trim();
    if (vercel) return vercel.slice(0, 64);
  }
  const forwarded = h.get("x-forwarded-for");
  if (forwarded) {
    const list = forwarded.split(",").map((s) => s.trim()).filter(Boolean);
    const hops = Number(process.env.TRUSTED_PROXY_HOPS ?? 0);
    if (list.length) {
      const pick = Number.isInteger(hops) && hops > 0 ? list[Math.max(0, list.length - hops)] : list[0];
      return pick.slice(0, 64);
    }
  }
  return (h.get("x-real-ip")?.trim() || "local").slice(0, 64);
}
