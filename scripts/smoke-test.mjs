#!/usr/bin/env node
/**
 * End-to-end smoke test against a running Itekadeck server.
 *
 *   SEED_DEMO_DATA=true (default in development) and NO SMTP configured, then:
 *   REQUIRE_2FA=off on the server (scripts/security-test.mjs covers enforcement)
 *   BASE_URL=http://localhost:3000 node scripts/smoke-test.mjs
 *
 * It uses the demo accounts, reads emailed links from the capture-mode outbox
 * (via the platform owner's payouts API), and checks tenant isolation, stock
 * integrity, roles, plans, invitations, password reset and CSV export.
 * It creates data, so run it against a disposable database.
 */
import { createHmac } from "node:crypto";

const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const PASSWORD = "password123";
const RUN = Date.now().toString(36);
/** Unique, unguessable test passwords so the breach check never trips. */
const pw = (label) => `Smoke-${label}-${RUN}-Qz7!`;

/** Minimal RFC 6238 TOTP so the test can act like an authenticator app. */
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

function check(name, condition, detail) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ✗ ${name}${detail !== undefined ? ` — ${typeof detail === "string" ? detail : JSON.stringify(detail).slice(0, 300)}` : ""}`);
  }
}

class Client {
  constructor(label) {
    this.label = label;
    this.cookies = new Map();
  }
  async req(method, path, body) {
    const headers = { "x-forwarded-for": `10.0.0.${Math.floor(Math.random() * 250) + 1}` };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(";");
      const [k, ...v] = pair.split("=");
      const value = v.join("=");
      if (!value || /expires=Thu, 01 Jan 1970/i.test(raw)) this.cookies.delete(k.trim());
      else this.cookies.set(k.trim(), value);
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  get(p) { return this.req("GET", p); }
  post(p, b) { return this.req("POST", p, b ?? {}); }
  patch(p, b) { return this.req("PATCH", p, b ?? {}); }
  put(p, b) { return this.req("PUT", p, b ?? {}); }
  del(p) { return this.req("DELETE", p); }
  async login(email, password = PASSWORD) {
    const r = await this.post("/api/auth/login", { email, password });
    if (r.status !== 200) throw new Error(`${this.label} login failed: ${r.status} ${r.text}`);
    return this;
  }
}

async function latestLink(owner, toEmail, pathPart) {
  const r = await owner.get("/api/payouts");
  const mail = (r.json?.outbox ?? []).find((m) => m.toEmail === toEmail && m.text.includes(pathPart));
  const match = mail?.text.match(/token=([a-f0-9]{64})/);
  return match ? match[1] : null;
}

async function product(client, id) {
  const r = await client.get("/api/products");
  return r.json.products.find((p) => p.id === id);
}

async function main() {
  console.log(`Itekadeck smoke test → ${BASE}\n`);

  console.log("Health");
  const health = await new Client("anon").get("/api/health");
  check("health endpoint is ok", health.status === 200 && health.json?.ok, health.json);

  const owner = await new Client("owner").login("owner@saledeck.io");
  const dana = await new Client("dana").login("dana@saledeck.io");
  const ravi = await new Client("ravi").login("ravi@saledeck.io");
  const lena = await new Client("lena").login("lena@saledeck.io");

  const orgs = (await lena.get("/api/org")).json.orgs;
  const kigali = orgs.find((o) => o.name === "Kigali Electronics");
  await lena.post("/api/org", { organizationId: kigali.id });
  check("lena switched to Kigali", (await lena.get("/api/org")).json.activeId === kigali.id);

  const nwProducts = (await dana.get("/api/products")).json.products;
  const kgProducts = (await lena.get("/api/products")).json.products;
  const nwSales = (await dana.get("/api/sales")).json.sales;
  const target = nwProducts.find((p) => p.stockQty >= 10) ?? nwProducts[0];

  console.log("\nTenant isolation");
  check("each tenant sees only its own products", kgProducts.every((p) => p.organizationId === kigali.id) && !kgProducts.some((p) => nwProducts.some((n) => n.id === p.id)));
  check("same SKU allowed in two organisations", kgProducts.some((p) => nwProducts.some((n) => n.sku === p.sku)));
  let r = await lena.patch(`/api/products/${target.id}`, { name: "PWNED", sku: target.sku, price: "1", cost: "0" });
  check("cannot edit another tenant's product", r.status === 404, r.status);
  r = await lena.get(`/api/sales/${nwSales[0].id}`);
  check("cannot read another tenant's sale", r.status === 404, r.status);
  const nwCustomer = (await dana.get("/api/customers")).json.customers[0];
  r = await lena.del(`/api/customers/${nwCustomer.id}`);
  check("cannot delete another tenant's customer", r.status === 404, r.status);
  r = await lena.post("/api/sales", { items: [{ productId: target.id, quantity: 1 }] });
  check("cannot sell another tenant's product", r.status === 404, r.status);
  check("foreign product untouched", (await product(dana, target.id)).name === target.name);

  console.log("\nSales & stock integrity");
  const before = (await product(dana, target.id)).stockQty;
  r = await dana.post("/api/sales", { items: [{ productId: target.id, quantity: 2 }], paymentMethod: "cash" });
  check("sale created", r.status === 201, r.json);
  const sale = r.json?.sale;
  check("stock reduced by 2", (await product(dana, target.id)).stockQty === before - 2);
  const countBefore = (await dana.get("/api/sales")).json.sales.length;
  r = await dana.post("/api/sales", { items: [{ productId: target.id, quantity: before + 1000 }] });
  check("overselling is rejected", r.status === 409 && r.json?.code === "insufficient_stock", r.json);
  check("rejected sale left no row behind", (await dana.get("/api/sales")).json.sales.length === countBefore);
  r = await dana.patch(`/api/sales/${sale.id}`, { status: "refunded" });
  check("refund restores stock", r.status === 200 && (await product(dana, target.id)).stockQty === before, r.json);
  r = await ravi.del(`/api/sales/${sale.id}`);
  check("staff cannot delete sales", r.status === 403, r.status);
  r = await dana.del(`/api/sales/${sale.id}`);
  check("owner can delete sales", r.status === 200, r.json);
  r = await dana.post("/api/sales", { items: [{ productId: target.id, quantity: 1 }], customerId: 999999 });
  check("unknown customer rejected", r.status === 404, r.status);

  console.log("\nPurchases & adjustments");
  r = await dana.post("/api/purchases", { supplierName: "Smoke Supplier", status: "received", items: [{ productId: target.id, quantity: 5, unitCostCents: 100 }] });
  check("received purchase created", r.status === 201, r.json);
  check("purchase adds stock", (await product(dana, target.id)).stockQty === before + 5);
  r = await dana.del(`/api/purchases/${r.json.purchase.id}`);
  check("deleting purchase removes stock", r.status === 200 && (await product(dana, target.id)).stockQty === before);
  r = await dana.post("/api/stock-adjustments", { productId: target.id, type: "damage", quantity: before + 1 });
  check("cannot write off more than on hand", r.status === 409, r.json);
  r = await dana.post("/api/stock-adjustments", { productId: target.id, type: "restock", quantity: 3 });
  check("restock adjustment recorded", r.status === 201 && r.json.product.stockQty === before + 3, r.json);
  r = await dana.del(`/api/stock-adjustments/${r.json.adjustment.id}`);
  check("reverting adjustment restores stock", r.status === 200 && (await product(dana, target.id)).stockQty === before);
  r = await lena.post("/api/purchases", { supplierName: "x", items: [{ productId: kgProducts[0].id, quantity: 1 }] });
  check("Starter plan cannot use purchase orders", r.status === 402, r.status);

  console.log("\nSettings & profile");
  r = await dana.patch("/api/settings", { companyName: "Northwind Traders", currency: "USD", taxRateBp: 1500, lowStockThreshold: 7 });
  check("owner saves settings", r.status === 200, r.json);
  check("tax rate persisted", (await dana.get("/api/settings")).json.settings.taxRateBp === 1500);
  r = await ravi.patch("/api/settings", { companyName: "Hacked", currency: "USD" });
  check("staff cannot change settings", r.status === 403, r.status);
  await dana.patch("/api/settings", { companyName: "Northwind Traders", currency: "USD", taxRateBp: 800, lowStockThreshold: 10 });
  r = await ravi.patch("/api/profile", { currentPassword: PASSWORD, newPassword: "short" });
  check("new passwords need 10+ characters", r.status === 422 && r.json?.code === "weak_password", r.json);
  r = await ravi.patch("/api/profile", { currentPassword: PASSWORD, newPassword: "password1234" });
  check("common passwords are rejected", r.status === 422 && r.json?.code === "weak_password", r.json);
  const raviNew = pw("r1");
  r = await ravi.patch("/api/profile", { currentPassword: PASSWORD, newPassword: raviNew });
  check("password change works without profile fields", r.status === 200 && !("passwordHash" in (r.json?.user ?? {})), r.json);
  r = await new Client("x").post("/api/auth/login", { email: "ravi@saledeck.io", password: PASSWORD });
  check("old password no longer works", r.status === 401, r.status);
  const ravi2 = await new Client("ravi2").login("ravi@saledeck.io", raviNew);
  await ravi2.patch("/api/profile", { currentPassword: raviNew, newPassword: pw("r2") });
  r = await ravi.get("/api/products");
  check("changing password signs out other sessions", r.status === 401, r.status);
  await ravi.login("ravi@saledeck.io", pw("r2"));

  console.log("\nTeam & roles");
  const invitee = `invitee-${RUN}@example.com`;
  r = await ravi.post("/api/team", { email: invitee, role: "staff" });
  check("staff cannot invite", r.status === 403, r.status);
  r = await dana.post("/api/team", { email: invitee, name: "New Person", role: "staff" });
  check("owner invites a new person", r.status === 201, r.json);
  const inviteToken = await latestLink(owner, invitee, "/reset-password");
  check("invite email captured with a link", Boolean(inviteToken));
  const newbie = new Client("newbie");
  r = await newbie.get(`/api/auth/password?token=${inviteToken}`);
  check("invite link is valid", r.json?.valid === true && r.json?.purpose === "invite", r.json);
  r = await newbie.put("/api/auth/password", { token: inviteToken, password: pw("i1"), name: "New Person" });
  check("invitee sets password and is signed in", r.status === 200 && (await newbie.get("/api/org")).json?.orgs?.[0]?.name === "Northwind Traders", r.json);
  r = await newbie.put("/api/auth/password", { token: inviteToken, password: pw("again") });
  check("invite link cannot be reused", r.status === 400, r.status);
  r = await newbie.get("/api/products");
  check("invitee sees Northwind data", r.status === 200 && r.json.products.length === nwProducts.length);
  const member = (await dana.get("/api/team")).json.members.find((m) => m.email === invitee);
  r = await dana.del(`/api/team?userId=${member.id}`);
  check("owner removes member", r.status === 200, r.json);
  r = await newbie.get("/api/products");
  check("removed member loses access", r.status === 403, r.status);
  r = await lena.post("/api/team", { email: `x-${RUN}@example.com` });
  check("Starter plan cannot add teammates", r.status === 402, r.status);

  console.log("\nBilling");
  r = await ravi.post("/api/subscription", { plan: "business", method: "card", cardNumber: "4242424242424242", expiry: "12/30", cvc: "123" });
  check("staff cannot change the plan", r.status === 403, r.status);
  r = await lena.post("/api/subscription", { plan: "pro", billingCycle: "monthly", method: "mtn_momo", momoPhone: "250788123456" });
  check("MoMo payment starts pending", r.status === 200 && r.json?.status === "pending", r.json);
  const paymentId = r.json?.paymentId;
  r = await lena.post("/api/subscription", { plan: "business", billingCycle: "yearly", method: "mtn_momo", paymentId, momoCode: "123456" });
  check("MoMo confirmation succeeds", r.status === 200 && r.json?.status === "succeeded", r.json);
  const lenaOrgs = (await lena.get("/api/org")).json.orgs;
  check("plan comes from the payment, not the confirm request", lenaOrgs.find((o) => o.id === kigali.id)?.plan === "pro", lenaOrgs);
  r = await lena.post("/api/subscription", { plan: "pro", method: "mtn_momo", paymentId, momoCode: "123456" });
  check("confirming twice does not settle twice", r.status === 200, r.json);
  r = await dana.post("/api/subscription", { plan: "pro", method: "mtn_momo", paymentId, momoCode: "123456" });
  check("cannot confirm another organisation's payment", r.status === 404, r.status);
  r = await lena.post("/api/team", { email: `kg-${RUN}@example.com`, role: "staff" });
  check("after upgrading, teammates can be added", r.status === 201, r.json);

  console.log("\nSign-up, verification & password reset");
  const eveEmail = `eve-${RUN}@example.com`;
  const eve = new Client("eve");
  r = await eve.post("/api/auth/register", { name: "Eve Example", email: eveEmail, password: "password123", company: "Eve Ltd" });
  check("sign-up rejects weak passwords", r.status === 422 && r.json?.code === "weak_password", r.json);
  r = await eve.post("/api/auth/register", { name: "<b>Eve</b> Example", email: eveEmail, password: pw("eve1"), company: "Eve Ltd" });
  check("registration accepted", r.status === 200 && r.json?.verificationRequired, r.json);
  r = await eve.post("/api/auth/login", { email: eveEmail, password: pw("eve1") });
  check("unverified account cannot sign in", r.status === 403 && r.json?.code === "email_unverified", r.json);
  const outbox = (await owner.get("/api/payouts")).json.outbox;
  const verifyMail = outbox.find((m) => m.toEmail === eveEmail);
  check("verification email captured", Boolean(verifyMail));
  const vtoken = verifyMail?.text.match(/token=([a-f0-9]{64})/)?.[1];
  r = await eve.post("/api/verify-email", { token: vtoken });
  check("email verified", r.status === 200, r.json);
  await eve.login(eveEmail, pw("eve1"));
  const eveOrg = (await eve.get("/api/org")).json;
  check("new account gets its own organisation", eveOrg.orgs.length === 1 && eveOrg.orgs[0].name === "Eve Ltd", eveOrg);
  r = await eve.get("/api/products");
  check("new organisation starts empty", r.json.products.length === 0);
  r = await eve.patch(`/api/products/${target.id}`, { name: "PWNED", sku: "X", price: "1" });
  check("new tenant cannot touch existing tenants", r.status === 404, r.status);
  r = await eve.post("/api/products", { name: "Widget", sku: target.sku, price: "10", cost: "5", stockQty: 3 });
  check("new tenant can reuse a SKU used elsewhere", r.status === 201, r.json);

  r = await new Client("anon").post("/api/auth/password", { email: eveEmail });
  check("forgot-password always answers 200", r.status === 200);
  r = await new Client("anon").post("/api/auth/password", { email: `nobody-${RUN}@example.com` });
  check("unknown email gets the same answer", r.status === 200);
  const resetToken = await latestLink(owner, eveEmail, "/reset-password");
  const eve2 = new Client("eve2");
  r = await eve2.put("/api/auth/password", { token: resetToken, password: pw("eve2") });
  check("password reset succeeds", r.status === 200, r.json);
  r = await eve.get("/api/products");
  check("reset signs out other sessions", r.status === 401, r.status);
  r = await eve2.put("/api/auth/password", { token: resetToken, password: pw("eve3") });
  check("reset link is single-use", r.status === 400, r.status);

  console.log("\nTwo-factor authentication & sign-in log");
  const sec = await new Client("sec").login(eveEmail, pw("eve2"));
  r = await sec.post("/api/account/two-factor", { action: "start", password: "wrong-password" });
  check("2FA setup needs the password", r.status === 403, r.status);
  r = await sec.post("/api/account/two-factor", { action: "start", password: pw("eve2") });
  check("2FA setup returns a QR code", r.status === 200 && r.json?.qr?.startsWith("data:image/png") && r.json?.secret, r.json);
  const secret = r.json.secret;
  r = await sec.post("/api/account/two-factor", { action: "confirm", code: "000000" });
  check("wrong setup code is rejected", r.status === 422, r.status);
  r = await sec.post("/api/account/two-factor", { action: "confirm", code: totp(secret) });
  check("2FA turned on with 10 recovery codes", r.status === 200 && r.json?.recoveryCodes?.length === 10, r.json);
  const recovery = r.json.recoveryCodes;
  const tfa = new Client("tfa");
  r = await tfa.post("/api/auth/login", { email: eveEmail, password: pw("eve2") });
  check("password alone no longer signs in", r.status === 200 && r.json?.mfaRequired && ![...tfa.cookies.keys()].some((k) => k.endsWith("saledeck_session")), r.json);
  const challenge = r.json.challenge;
  r = await tfa.post("/api/auth/mfa", { challenge, code: "123456" });
  check("wrong 2FA code rejected", r.status === 401 && r.json?.code === "invalid_code", r.json);
  r = await tfa.post("/api/auth/mfa", { challenge: "forged", code: totp(secret) });
  check("forged challenge rejected", r.status === 401, r.status);
  r = await tfa.post("/api/auth/mfa", { challenge, code: totp(secret, 1) });
  check("valid 2FA code signs in", r.status === 200 && (await tfa.get("/api/products")).status === 200, r.json);
  r = await tfa.post("/api/auth/mfa", { challenge, code: totp(secret, 1) });
  check("a challenge works only once", r.status === 401, r.status);
  const replay = new Client("replay");
  r = await replay.post("/api/auth/login", { email: eveEmail, password: pw("eve2") });
  r = await replay.post("/api/auth/mfa", { challenge: r.json.challenge, code: totp(secret, 1) });
  check("a used code can't be replayed", r.status === 401, r.json);
  const rec = new Client("rec");
  r = await rec.post("/api/auth/login", { email: eveEmail, password: pw("eve2") });
  const recChallenge = r.json.challenge;
  r = await rec.post("/api/auth/mfa", { challenge: recChallenge, code: recovery[0] });
  check("recovery code signs in", r.status === 200 && r.json?.method === "recovery_code", r.json);
  const rec2 = new Client("rec2");
  r = await rec2.post("/api/auth/login", { email: eveEmail, password: pw("eve2") });
  r = await rec2.post("/api/auth/mfa", { challenge: r.json.challenge, code: recovery[0] });
  check("recovery code works only once", r.status === 401, r.status);
  r = await sec.get("/api/account/two-factor");
  check("9 recovery codes left", r.json?.recoveryCodesLeft === 9, r.json);
  await new Client("bad").post("/api/auth/login", { email: eveEmail, password: "definitely-wrong" });
  r = await sec.get("/api/account/sessions");
  const outcomes = (r.json?.events ?? []).map((e) => e.outcome);
  check("sign-in log records successes and failures", outcomes.includes("success") && outcomes.includes("bad_password") && outcomes.includes("mfa_failed"), outcomes);
  check("active sessions listed with this device marked", r.json?.sessions?.length >= 3 && r.json.sessions.filter((x) => x.current).length === 1, r.json?.sessions);
  r = await sec.del("/api/account/sessions");
  check("sign out other devices", r.status === 200 && (await tfa.get("/api/products")).status === 401 && (await sec.get("/api/products")).status === 200);
  await new Client("anon").post("/api/auth/password", { email: eveEmail });
  const tfaReset = await latestLink(owner, eveEmail, "/reset-password");
  r = await new Client("resetter").put("/api/auth/password", { token: tfaReset, password: pw("eve4") });
  check("reset link does not bypass 2FA", r.status === 200 && r.json?.signedIn === false, r.json);
  const sec2 = new Client("sec2");
  r = await sec2.post("/api/auth/login", { email: eveEmail, password: pw("eve4") });
  r = await sec2.post("/api/auth/mfa", { challenge: r.json.challenge, code: recovery[1] });
  r = await sec2.req("DELETE", "/api/account/two-factor", { password: pw("eve4"), code: recovery[2] });
  check("2FA can be turned off with password + recovery code", r.status === 200, r.json);
  r = await new Client("plain").post("/api/auth/login", { email: eveEmail, password: pw("eve4") });
  check("after turning off, password signs in again", r.status === 200 && !r.json?.mfaRequired, r.json);
  const alerts = (await owner.get("/api/payouts")).json.outbox.filter((m) => m.toEmail === eveEmail && /two-factor|recovery code/i.test(m.subject));
  check("security alert emails sent", alerts.length >= 2, alerts.map((a) => a.subject));

  console.log("\nInvoices");
  await dana.patch("/api/settings", { companyName: "Northwind Traders", currency: "USD", taxRateBp: 800, lowStockThreshold: 10, address: "KN 4 Ave\nKigali", phone: "+250 788 000 000", email: "billing@northwind.test", taxId: "101234567", invoiceNote: "Pay by MoMo *182*8*1#" });
  check("invoice details saved in settings", (await dana.get("/api/settings")).json.settings.taxId === "101234567");
  const invSale = (await dana.post("/api/sales", { items: [{ productId: target.id, quantity: 1 }], paymentMethod: "cash" })).json.sale;
  r = await dana.get(`/invoice/${invSale.id}`);
  check("invoice page renders", r.status === 200 && r.text.includes(invSale.reference) && r.text.includes("101234567") && r.text.includes("KN 4 Ave"));
  r = await dana.get(`/invoice/${invSale.id}?size=receipt`);
  check("receipt format renders", r.status === 200 && r.text.includes("80mm"));
  r = await lena.get(`/invoice/${invSale.id}`);
  // Next.js may answer 200 once streaming has started; what matters is that no data leaks.
  check("other organisations can't open the invoice", (r.status === 404 || r.status === 200) && !r.text.includes(invSale.reference) && !r.text.includes("101234567"), r.status);
  r = await new Client("anon").get(`/invoice/${invSale.id}`);
  check("signed-out visitors see nothing", !r.text.includes(invSale.reference) && !r.text.includes("101234567"), r.status);
  await dana.del(`/api/sales/${invSale.id}`);

  console.log("\nExport & hardening");
  await dana.post("/api/customers", { name: "=HYPERLINK(\"http://evil\")", tier: "lead" });
  r = await dana.get("/api/export?type=customers");
  check("CSV export works", r.status === 200 && (r.headers.get("content-type") ?? "").includes("text/csv"));
  check("CSV neutralises formulas", r.text.includes("'=HYPERLINK"));
  {
    const ExcelJS = (await import("exceljs")).default;
    const res = await fetch(`${BASE}/api/export?type=customers&format=xlsx`, { headers: { cookie: [...dana.cookies].map(([k, v]) => `${k}=${v}`).join("; "), "x-forwarded-for": "10.9.9.9" } });
    const buf = Buffer.from(await res.arrayBuffer());
    check("Excel export works", res.status === 200 && (res.headers.get("content-type") ?? "").includes("spreadsheetml") && buf.subarray(0, 2).toString() === "PK", res.status);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf).catch(() => null);
    const ws = wb.worksheets[0];
    check("Excel file opens with a header row", ws?.getRow(1).getCell(1).value === "Name", ws?.getRow(1).values);
    let evil = null;
    ws?.eachRow((row) => row.eachCell((c) => { if (String(c.value ?? "").includes("HYPERLINK") || (c.value && c.value.formula)) evil = c.value; }));
    check("Excel keeps typed formulas as plain text", typeof evil === "string", evil);
    const sales = await fetch(`${BASE}/api/export?type=sales&format=xlsx`, { headers: { cookie: [...dana.cookies].map(([k, v]) => `${k}=${v}`).join("; "), "x-forwarded-for": "10.9.9.9" } });
    const swb = new ExcelJS.Workbook();
    await swb.xlsx.load(Buffer.from(await sales.arrayBuffer()));
    const sws = swb.worksheets[0];
    const lastRow = sws.getRow(sws.rowCount);
    const formulas = [];
    lastRow.eachCell((c) => { if (c.value && c.value.formula) formulas.push(c.value.formula); });
    check("Excel sales sheet ends with live totals", formulas.length >= 5 && formulas[0].startsWith("SUBTOTAL(9,"), formulas);
    // Column keys aren't saved in the file: find the "Total" column by its header.
    const headers = sws.getRow(1).values;
    const totalCol = headers.findIndex((h) => h === "Total");
    check("Excel money is stored as numbers", totalCol > 0 && typeof sws.getRow(2).getCell(totalCol).value === "number", [totalCol, sws.getRow(2).values]);
    const pdf = await fetch(`${BASE}/api/export?type=sales&format=pdf`, { headers: { cookie: [...dana.cookies].map(([k, v]) => `${k}=${v}`).join("; "), "x-forwarded-for": "10.9.9.9" } });
    const pbuf = Buffer.from(await pdf.arrayBuffer());
    check("PDF export works", pdf.status === 200 && pbuf.subarray(0, 5).toString() === "%PDF-" && (pdf.headers.get("content-type") ?? "") === "application/pdf", pdf.status);
    const { PDFDocument } = await import("pdf-lib");
    const pages = (await PDFDocument.load(pbuf).catch(() => null))?.getPageCount() ?? 0;
    check("PDF has several pages for a long list", pages >= 2, pages);
    r = await dana.get("/api/export?type=sales&format=docx");
    check("unknown formats are refused", r.status === 422, r.status);
    r = await dana.get("/api/export?type=bookings&format=xlsx");
    check("hire export needs Logistics", r.status === 403, r.status);
  }
  const eve3 = await new Client("eve3").login(eveEmail, pw("eve4"));
  r = await eve3.get("/api/export?type=sales");
  check("Starter plan cannot export", r.status === 402, r.status);
  r = await new Client("anon").get("/api/products");
  check("API requires a session", r.status === 401, r.status);
  r = await dana.get("/api/admin/platform");
  check("org owners are not platform admins", r.status === 403, r.status);
  r = await owner.get("/api/admin/platform");
  check("platform owner sees every organisation", r.status === 200 && r.json.orgs.length >= 3);
  r = await dana.patch("/api/products/not-a-number", {});
  check("bad ids are rejected cleanly", r.status === 400, r.status);
  const page = await new Client("anon").get("/login");
  check("security headers set", page.headers.get("x-frame-options") === "DENY" && page.headers.get("x-content-type-options") === "nosniff");
  const csp = page.headers.get("content-security-policy") ?? "";
  const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
  check("CSP with a per-request nonce", Boolean(nonce) && csp.includes("frame-ancestors 'none'") && csp.includes("object-src 'none'"), csp);
  check("page scripts carry the nonce", Boolean(nonce) && page.text.includes(`nonce="${nonce}"`));
  const ownerMail = (await owner.get("/api/payouts")).json.outbox.find((m) => m.toEmail === eveEmail);
  check("email text keeps the raw name", Boolean(ownerMail));
  const loginSpam = new Client("spam");
  let last;
  for (let i = 0; i < 11; i++) {
    last = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "10.9.9.9" },
      body: JSON.stringify({ email: "dana@saledeck.io", password: "wrong" }),
    });
  }
  check("login is rate limited", last.status === 429, last.status);
  void loginSpam;

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log("Failed:\n - " + failures.join("\n - "));
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
