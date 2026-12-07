#!/usr/bin/env node
/**
 * 2.9 checks: Itekadeck contact and "Powered by", company contact from sign-up,
 * owner-only prices, discounts, Pro gifts, ban/delete, and unguessable links.
 * Run against a server started with SEED_DEMO_DATA=true REQUIRE_2FA=off
 * ALLOW_SANDBOX_PAYMENTS=true on a FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/owner-test.mjs
 */
const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const PASSWORD = "password123";
const RUN = Date.now().toString(36);
let passed = 0;
const failures = [];
const check = (name, ok, detail) => {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 300)}` : ""}`);
  }
};
let ipN = 1;
class Client {
  constructor() {
    this.cookies = new Map();
    this.ip = `10.77.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;
  }
  async req(method, path, body, extra = {}) {
    const headers = { "x-forwarded-for": this.ip, ...extra };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(";");
      const [k, ...v] = pair.split("=");
      if (/expires=Thu, 01 Jan 1970/i.test(raw) || /max-age=0/i.test(raw)) this.cookies.delete(k.trim());
      else this.cookies.set(k.trim(), v.join("="));
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const text = buf.toString("utf8");
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, text, buf, headers: res.headers };
  }
  get(p) { return this.req("GET", p); }
  post(p, b) { return this.req("POST", p, b ?? {}); }
  patch(p, b) { return this.req("PATCH", p, b ?? {}); }
  del(p) { return this.req("DELETE", p); }
  async login(email, password = PASSWORD) {
    const r = await this.post("/api/auth/login", { email, password });
    if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${r.text}`);
    return this;
  }
}
const strong = (s) => `Str0ng-${s}-Passphrase!`;
const iso = (daysFromNow, hour = 9) => {
  const d = new Date(Date.now() + daysFromNow * 86400000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};
// 1×1 PNG and a WebP header — real image bytes the server can sniff.
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FAKE_PNG = `data:image/png;base64,${Buffer.from("<html><script>alert(1)</script></html>").toString("base64")}`;

// With a loading boundary Next streams redirects and 404s: 200 + a marker, and no page content.
const redirectsTo = (r, path) =>
  (r.status >= 300 && r.status < 400 && (r.headers.get("location") ?? "").includes(path)) || new RegExp(`NEXT_REDIRECT;(replace|push);${path}`).test(r.text);
const redirects = (r) => (r.status >= 300 && r.status < 400) || /NEXT_REDIRECT;/.test(r.text);
const isNotFound = (r) => r.status === 404 || r.text.includes("NEXT_HTTP_ERROR_FALLBACK;404");

async function registerCompany(owner, label, extra = {}) {
  const client = new Client();
  const email = `${label.toLowerCase()}-${RUN}@example.com`;
  const r = await client.post("/api/auth/register", { name: `${label} Owner`, email, password: strong(label), company: `${label} ${RUN}`, products: ["sales", "shop"], ...extra });
  if (r.status !== 200) throw new Error(`register ${label}: ${r.text}`);
  const outbox = (await owner.get("/api/payouts")).json.outbox;
  const token = outbox.find((m) => m.toEmail === email)?.text.match(/token=([a-f0-9]{64})/)?.[1];
  await client.post("/api/verify-email", { token });
  await client.login(email, strong(label));
  const org = (await client.get("/api/org")).json.orgs[0];
  return { client, email, org, name: `${label} ${RUN}` };
}
const orgsOf = async (owner) => (await owner.get("/api/admin/platform")).json.orgs;

async function main() {
  console.log(`Owner & platform test (2.9) → ${BASE}\n`);
  const owner = await new Client().login("owner@saledeck.io");
  const dana = await new Client().login("dana@saledeck.io");
  const anon = new Client();
  let r;

  console.log("Itekadeck contact & powered-by");
  r = await anon.get("/");
  check("home page shows the support phone and email", r.text.includes("0785193454") && r.text.includes("itekadeck@gmail.com"), null);
  r = await anon.get("/shop/iteka-logistics");
  check("company website says Powered by Itekadeck 2026", r.text.includes("Powered by Itekadeck 2026"), null);
  check("demo company contact is the Itekadeck line", r.text.includes("0785193454") && r.text.includes("itekadeck@gmail.com"), null);
  r = await anon.get("/shop/northwind/account");
  check("customer account page says Powered by Itekadeck 2026", r.text.includes("Powered by Itekadeck 2026"), null);
  r = await dana.get("/dashboard");
  check("dashboard shows the greeting, clock, settings button and support", /Good (morning|afternoon|evening)/.test(r.text) && r.text.includes("Current time") && r.text.includes('aria-label="Settings"') && r.text.includes("0785193454"), null);
  r = await anon.get("/.well-known/security.txt");
  check("security.txt points to the support email", r.status === 200 && r.text.includes("mailto:itekadeck@gmail.com"), r.text);

  console.log("\nCompany contact comes from sign-up");
  r = await new Client().post("/api/auth/register", { name: "Bad Phone", email: `badphone-${RUN}@example.com`, password: strong("bp"), phone: "call me", products: ["sales"] });
  check("a nonsense phone number is refused", r.status === 422, r.json);
  const acme = await registerCompany(owner, "Acme", { phone: "0788 111 222" });
  r = await acme.client.get("/api/settings");
  check("sign-up phone and email become the company contact", r.json?.settings?.phone === "0788 111 222" && r.json?.settings?.email === acme.email, r.json?.settings);
  const s0 = r.json.settings;
  r = await acme.client.patch("/api/settings", { ...s0, phone: "0722 333 444", email: `hello-${RUN}@acme.example` });
  r = await acme.client.get("/api/settings");
  check("the company can change its contact any time", r.json?.settings?.phone === "0722 333 444" && r.json?.settings?.email === `hello-${RUN}@acme.example`, r.json?.settings);
  r = await dana.get("/api/settings");
  check("…without touching any other company", r.json?.settings?.phone !== "0722 333 444", r.json?.settings?.phone);

  console.log("\nOnly the platform owner");
  r = await dana.patch("/api/admin/settings", { prices: { pro: { monthly: 1 } } });
  check("a company owner can't change prices", r.status === 403, r.status);
  r = await dana.patch("/api/admin/platform", { organizationId: acme.org.id, action: "gift", plan: "pro", months: 3 });
  check("…or gift plans", r.status === 403, r.status);
  r = await dana.req("DELETE", "/api/admin/users", { userId: 2, confirm: true });
  check("…or delete accounts", r.status === 403, r.status);
  r = await dana.patch("/api/admin/users", { userId: 3, isBlocked: true });
  check("…or ban accounts", r.status === 403, r.status);

  console.log("\nPrices set by the owner");
  r = await owner.patch("/api/admin/settings", { prices: { pro: { monthly: "0.50" } } });
  check("a price under $1 is refused", r.status === 422, r.json);
  r = await owner.patch("/api/admin/settings", { prices: { pro: { monthly: "35", yearly: "350" }, business: { monthly: "99", yearly: "990" } } });
  check("owner raises Pro to $35 and Business to $99", r.status === 200 && r.json.prices.pro.monthlyCents === 3500 && r.json.prices.business.monthlyCents === 9900, r.json);
  r = await anon.get("/");
  check("home page shows the new prices", r.text.includes("$35") && r.text.includes("$99"), null);
  r = await owner.patch("/api/admin/settings", { supportPhone: "not a phone" });
  check("a bad support phone is refused", r.status === 422, r.status);

  console.log("\nDiscounts");
  r = await owner.patch("/api/admin/platform", { organizationId: acme.org.id, action: "discount", percent: 95 });
  check("more than 90% is refused", r.status === 422, r.json);
  r = await owner.patch("/api/admin/platform", { organizationId: acme.org.id, action: "discount", percent: 20, endsAt: "2099-12-31", note: "Launch partner" });
  check("owner gives Acme 20% off", r.status === 200 && r.json.discountPercent === 20, r.json);
  r = await acme.client.get("/dashboard/subscription");
  const page = r.text.replaceAll("<!-- -->", "");
  check("Acme sees 20% off and the discounted Pro price ($28, was $35)", page.includes("20% off") && page.includes("$28") && page.includes("$35"), null);
  r = await acme.client.post("/api/subscription", { plan: "pro", billingCycle: "monthly", method: "card", cardNumber: "4242424242424242", expiry: "12/30", cvc: "123", cardName: "Acme" });
  check("Acme pays the discounted price: $35 − 20% = $28", r.status === 200 && r.json.amountCents === 2800, r.json);
  r = await acme.client.get("/api/notifications");
  check("Acme was told about the discount", (r.json?.notifications ?? []).some((n) => n.kind === "plan_discount"), r.json);
  r = await owner.patch("/api/admin/platform", { organizationId: acme.org.id, action: "discount", percent: 0 });
  check("owner removes the discount", r.status === 200 && (await orgsOf(owner)).find((o) => o.id === acme.org.id)?.discountPercent === 0, r.json);

  console.log("\nPro gifts for Starter companies");
  const gift = await registerCompany(owner, "Giftee");
  r = await owner.patch("/api/admin/platform", { organizationId: acme.org.id, action: "gift", plan: "pro", months: 3 });
  check("a company already paying for Pro can't be gifted", r.status === 409, r.json);
  r = await owner.patch("/api/admin/platform", { organizationId: gift.org.id, action: "gift", plan: "pro", months: 0 });
  check("0 months is refused", r.status === 422, r.json);
  r = await owner.patch("/api/admin/platform", { organizationId: gift.org.id, action: "gift", plan: "pro", months: 3 });
  const ends = new Date(r.json?.giftEndsAt ?? 0).getTime();
  check("owner gifts Pro for 3 months", r.status === 200 && Math.abs(ends - (Date.now() + 90 * 86400000)) < 86400000, r.json);
  r = await gift.client.get("/api/org");
  check("the company is on Pro now", r.json.orgs[0].plan === "pro", r.json.orgs[0]);
  r = await gift.client.get("/dashboard/subscription");
  check("its billing page says it's a gift with an end date", r.text.includes("A gift from Itekadeck"), null);
  r = await gift.client.get("/api/notifications");
  check("the company was notified of the gift", (r.json?.notifications ?? []).some((n) => n.kind === "plan_gift"), r.json?.notifications?.map((n) => n.kind));
  r = await gift.client.post("/api/team", { email: `gift-team-${RUN}@example.com`, role: "staff" });
  check("Pro features work during the gift (team seats)", r.status === 201, r.json);
  r = await owner.patch("/api/admin/platform", { organizationId: gift.org.id, action: "gift", plan: "pro", months: 1 });
  check("gifting again adds to the current gift", r.status === 200 && new Date(r.json.giftEndsAt).getTime() > ends + 25 * 86400000, r.json);
  r = await owner.patch("/api/admin/platform", { organizationId: gift.org.id, action: "endGift" });
  check("owner can end a gift early", r.status === 200 && (await gift.client.get("/api/org")).json.orgs[0].plan === "free", r.json);

  console.log("\nLinks don't show record numbers");
  r = await dana.get("/api/sales");
  const sale = r.json.sales[0];
  check("sales carry an unguessable link code", /^s_[A-Za-z0-9_-]{22}$/.test(sale.docId ?? ""), sale.docId);
  r = await dana.get(`/invoice/${sale.docId}`);
  check("the invoice opens with that code", r.status === 200 && r.text.includes(sale.reference), r.status);
  const forged = sale.docId.slice(0, -2) + (sale.docId.endsWith("AA") ? "BB" : "AA");
  r = await dana.get(`/invoice/${forged}`);
  check("a changed code opens nothing", isNotFound(r), r.status);
  r = await (await new Client().login("lena@saledeck.io")).get(`/invoice/${sale.docId}`);
  check("another company can't open it even with the code", isNotFound(r), r.status);
  const amani = new Client();
  await amani.post("/api/shop/northwind/account", { action: "login", email: "amani@example.com", password: PASSWORD });
  r = await amani.get("/api/shop/northwind/account");
  const inv = (r.json?.invoices ?? [])[0];
  check("customer invoices carry a link code", /^i_[A-Za-z0-9_-]{22}$/.test(inv?.docId ?? ""), inv);
  r = await amani.get(`/shop/northwind/account/invoice/${inv?.docId}`);
  check("the customer's invoice opens with its code", r.status === 200 && !isNotFound(r) && r.text.includes(inv?.number ?? "-"), r.status);
  r = await amani.get(`/shop/northwind/account/invoice/${inv?.id}`);
  check("the plain number no longer opens it", isNotFound(r), r.status);

  console.log("\nBan and delete");
  const temp = await registerCompany(owner, "Tempco");
  const tempUser = (await owner.get("/api/admin/users")).json.users.find((u) => u.email === temp.email);
  r = await owner.patch("/api/admin/users", { userId: tempUser.id, isBlocked: true });
  check("owner bans an account", r.status === 200, r.json);
  r = await new Client().post("/api/auth/login", { email: temp.email, password: strong("Tempco") });
  check("a banned account can't sign in", r.status !== 200, r.status);
  r = await temp.client.get("/api/products");
  check("…and is signed out everywhere", r.status === 401 || r.status === 403, r.status);
  await owner.patch("/api/admin/users", { userId: tempUser.id, isBlocked: false });
  r = await owner.req("DELETE", "/api/admin/users", { userId: tempUser.id });
  check("delete shows a preview first: their own company goes with them", r.status === 200 && r.json.preview.companiesDeleted.includes(temp.name), r.json);
  check("…and nothing is deleted yet", (await orgsOf(owner)).some((o) => o.id === temp.org.id), null);
  const danaId = (await owner.get("/api/admin/users")).json.users.find((u) => u.email === "dana@saledeck.io").id;
  r = await owner.req("DELETE", "/api/admin/users", { userId: danaId });
  check("deleting a company owner with a team hands the company over", r.status === 200 && r.json.preview.companiesHandedOver.some((c) => c.name === "Northwind Traders"), r.json);
  const ownerId = (await owner.get("/api/admin/users")).json.users.find((u) => u.email === "owner@saledeck.io").id;
  r = await owner.req("DELETE", "/api/admin/users", { userId: ownerId, confirm: true });
  check("the owner can't delete their own account", r.status === 400, r.json);
  r = await owner.req("DELETE", "/api/admin/users", { userId: tempUser.id, confirm: true });
  check("owner deletes the account", r.status === 200 && r.json.deleted.companiesDeleted.includes(temp.name), r.json);
  r = await new Client().post("/api/auth/login", { email: temp.email, password: strong("Tempco") });
  check("the deleted account can't sign in", r.status !== 200, r.status);
  check("its one-person company is gone", !(await orgsOf(owner)).some((o) => o.id === temp.org.id), null);

  const doomed = await registerCompany(owner, "Doomed");
  r = await owner.patch("/api/admin/platform", { organizationId: doomed.org.id, action: "delete", confirmName: "wrong" });
  check("deleting a company needs its exact name", r.status === 422, r.json);
  r = await owner.patch("/api/admin/platform", { organizationId: doomed.org.id, action: "delete", confirmName: doomed.name });
  check("owner deletes a company", r.status === 200 && !(await orgsOf(owner)).some((o) => o.id === doomed.org.id), r.json);
  r = await doomed.client.get("/api/products");
  check("its former owner has no company any more", r.status !== 200, r.status);

  // Back to the default prices for other test runs.
  await owner.patch("/api/admin/settings", { prices: { pro: { monthly: "29", yearly: "279" }, business: { monthly: "89", yearly: "859" } } });

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
