#!/usr/bin/env node
/**
 * Tests the 2.3 security layers against a running server started with
 *   NODE_ENV=production REQUIRE_2FA=admins SEED_DEMO_DATA=true (no SMTP)
 * on a FRESH database:  BASE_URL=http://localhost:3000 node scripts/security-test.mjs
 */
import { createHmac } from "node:crypto";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const PASSWORD = "password123";

function totp(base32, offsetSteps = 0) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0;
  const bytes = [];
  for (const ch of base32.replace(/\s/g, "").toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offsetSteps));
  const h = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, "0");
}

let passed = 0;
const failures = [];
function check(name, ok, detail) {
  if (ok) { passed++; console.log(`  ✓ ${name}`); }
  else { failures.push(name); console.log(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ""}`); }
}

let ipCounter = 1;
class Client {
  constructor(label, ip) { this.label = label; this.cookies = new Map(); this.ip = ip ?? `10.1.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`; }
  async req(method, path, body, extra = {}) {
    const headers = { "x-forwarded-for": this.ip, ...extra };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    const setCookies = res.headers.getSetCookie?.() ?? [];
    for (const raw of setCookies) {
      const [pair] = raw.split(";");
      const [k, ...v] = pair.split("=");
      const value = v.join("=");
      if (!value || /expires=Thu, 01 Jan 1970/i.test(raw)) this.cookies.delete(k.trim());
      else this.cookies.set(k.trim(), value);
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* html */ }
    return { status: res.status, json, text, headers: res.headers, setCookies };
  }
  get(p, h) { return this.req("GET", p, undefined, h); }
  post(p, b, h) { return this.req("POST", p, b ?? {}, h); }
  del(p, b) { return this.req("DELETE", p, b); }
  async login(email, password = PASSWORD) {
    const r = await this.post("/api/auth/login", { email, password });
    if (r.status !== 200) throw new Error(`${this.label} login failed: ${r.status} ${r.text}`);
    this.lastLogin = r;
    return this;
  }
}

async function enable2fa(client, password = PASSWORD) {
  let r = await client.post("/api/account/two-factor", { action: "start", password });
  const secret = r.json?.secret;
  r = await client.post("/api/account/two-factor", { action: "confirm", code: totp(secret) });
  return { secret, ok: r.status === 200, codes: r.json?.recoveryCodes };
}

async function main() {
  console.log(`Itekadeck security test → ${BASE}\n`);
  const health = await new Client("anon").get("/api/health");
  check("health is minimal in production", health.json?.ok === true && !("bootstrap" in health.json) && !("dialect" in health.json), health.json);

  console.log("\nSession cookie");
  const dana = await new Client("dana").login("dana@saledeck.io");
  const cookie = dana.lastLogin.setCookies.find((c) => c.includes("saledeck_session")) ?? "";
  check("cookie uses the __Host- prefix", cookie.startsWith("__Host-saledeck_session="), cookie.slice(0, 40));
  check("cookie is HttpOnly, Secure, SameSite=Lax, Path=/", /HttpOnly/i.test(cookie) && /Secure/i.test(cookie) && /SameSite=lax/i.test(cookie) && /Path=\//i.test(cookie) && !/Domain=/i.test(cookie), cookie);
  const maxAge = Number(cookie.match(/Max-Age=(\d+)/i)?.[1] ?? 0);
  const expires = cookie.match(/Expires=([^;]+)/i)?.[1];
  const days = maxAge ? maxAge / 86400 : (new Date(expires) - Date.now()) / 86400000;
  check("session lifetime is 7 days", days > 6.9 && days < 7.1, days);

  console.log("\nREQUIRE_2FA=admins");
  let r = await dana.get("/api/products");
  check("org owner without 2FA is blocked from data", r.status === 403 && r.json?.code === "two_factor_required", r.json);
  // Demo data that must never appear before 2FA is set up.
  const leak = (t) => /INV-10\d\d|Habimana|Uwase/.test(t);
  r = await dana.get("/dashboard/sales");
  const redirected = (res) =>
    (res.status === 307 && res.headers.get("location")?.endsWith("/dashboard/security-setup")) ||
    (res.status === 200 && res.text.includes("/dashboard/security-setup") && res.text.includes("NEXT_REDIRECT"));
  check("dashboard pages redirect to the setup page", redirected(r), r.status);
  check("no business data is rendered before 2FA", !leak(r.text) && !leak((await dana.get("/dashboard/customers", { rsc: "1" })).text));
  r = await dana.get("/dashboard/security-setup");
  check("setup page renders", r.status === 200 && r.text.includes("Two-factor authentication is required"), r.status);
  r = await dana.get(`/invoice/1`);
  check("invoice page is gated too", redirected(r) && !leak(r.text), r.status);
  r = await dana.get("/api/account/two-factor");
  check("own security endpoints still work", r.status === 200, r.status);
  const ravi = await new Client("ravi").login("ravi@saledeck.io");
  r = await ravi.get("/api/products");
  check("staff without 2FA are not blocked (admins policy)", r.status === 200, r.status);
  const owner = await new Client("owner").login("owner@saledeck.io");
  r = await owner.get("/api/payouts");
  check("platform owner without 2FA is blocked", r.status === 403 && r.json?.code === "two_factor_required", r.json);

  const { secret, ok } = await enable2fa(dana);
  check("owner can turn 2FA on from the gate", ok);
  r = await dana.get("/api/products");
  check("data unlocks once 2FA is on", r.status === 200, r.status);
  r = await dana.get("/dashboard/sales");
  check("dashboard unlocks once 2FA is on", r.status === 200, r.status);
  r = await dana.del("/api/account/two-factor", { password: PASSWORD, code: totp(secret, 1) });
  check("required 2FA can't be switched off", r.status === 403 && r.json?.code === "two_factor_required", r.json);

  const ownerTfa = await enable2fa(owner);
  check("platform owner 2FA set up", ownerTfa.ok);

  console.log("\nCross-site request forgery");
  r = await dana.post("/api/customers", { name: "CSRF Victim" }, { origin: "https://evil.example" });
  check("cross-origin write is blocked", r.status === 403 && r.json?.code === "csrf", r.json);
  r = await dana.post("/api/customers", { name: "CSRF Victim" }, { "sec-fetch-site": "cross-site" });
  check("cross-site fetch metadata is blocked", r.status === 403, r.status);
  r = await dana.req("DELETE", "/api/products/999999", undefined, { origin: "null" });
  check("opaque 'null' origin is blocked", r.status === 403, r.status);
  r = await dana.post("/api/customers", { name: "Same-origin customer" }, { origin: BASE });
  check("same-origin write is allowed", r.status === 200 || r.status === 201, r.json);
  r = await dana.get("/api/products", { origin: "https://evil.example" });
  check("reads aren't affected (no CORS headers granted)", r.status === 200 && !r.headers.get("access-control-allow-origin"), r.status);

  console.log("\nRequest hardening (2.8)");
  const raw = (method, path, body, headers = {}) =>
    fetch(BASE + path, { method, headers: { "x-forwarded-for": "10.9.9.9", ...headers, ...(dana.cookies.size ? { cookie: [...dana.cookies].map(([k, v]) => `${k}=${v}`).join("; ") } : {}) }, body, redirect: "manual" });
  let h = await raw("POST", "/api/customers", "name=Form+CSRF", { "content-type": "application/x-www-form-urlencoded", origin: BASE });
  check("HTML-form style bodies are refused (415)", h.status === 415, h.status);
  h = await raw("POST", "/api/customers", JSON.stringify({ name: "Plain text" }), { "content-type": "text/plain", origin: BASE });
  check("text/plain 'simple request' bodies are refused", h.status === 415, h.status);
  h = await raw("POST", "/api/customers", JSON.stringify({ name: "x".repeat(200_000) }), { "content-type": "application/json", origin: BASE });
  check("oversized JSON bodies are refused (413)", h.status === 413, h.status);
  h = await raw("GET", "/api/products");
  check("API responses are never cached", /no-store/.test(h.headers.get("cache-control") ?? ""), h.headers.get("cache-control"));
  h = await raw("GET", "/login");
  check("pages send Cross-Origin-Resource-Policy and COOP", h.headers.get("cross-origin-resource-policy") === "same-origin" && h.headers.get("cross-origin-opener-policy") === "same-origin", [h.headers.get("cross-origin-resource-policy")]);
  check("server software isn't advertised", !h.headers.get("x-powered-by"), h.headers.get("x-powered-by"));
  h = await raw("GET", "/api/cron/reminders", undefined, { authorization: "Bearer guess" });
  check("scheduled jobs are hidden without their secret", h.status === 404, h.status);


  console.log("\nAccount lockout (distributed guessing)");
  let last;
  for (let i = 0; i < 10; i++) last = await new Client(`guess${i}`).post("/api/auth/login", { email: "lena@saledeck.io", password: `wrong-${i}` });
  check("each guess from a new IP gets 'incorrect password'", last.status === 401, last.status);
  r = await new Client("lena-real").post("/api/auth/login", { email: "lena@saledeck.io", password: PASSWORD });
  check("account is locked after 10 failures from any IPs", r.status === 429 && Number(r.headers.get("retry-after")) > 0, [r.status, r.headers.get("retry-after")]);
  const o2 = new Client("owner2");
  o2.ip = "10.200.0.1";
  let lr = await o2.post("/api/auth/login", { email: "owner@saledeck.io", password: PASSWORD });
  lr = await o2.post("/api/auth/mfa", { challenge: lr.json.challenge, code: totp(ownerTfa.secret, 1) });
  const outbox = (await o2.get("/api/payouts")).json?.outbox ?? [];
  check("owner of the locked account is emailed", outbox.some((m) => m.toEmail === "lena@saledeck.io" && /paused/i.test(m.subject)), outbox.map((m) => m.subject).slice(0, 5));

  console.log("\nIdle timeout");
  if (process.env.IDLE_SQL_HINT) console.log("  (checked separately against the database)");

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) { console.log("Failed:\n - " + failures.join("\n - ")); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
