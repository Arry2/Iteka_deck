#!/usr/bin/env node
/**
 * 2.7 checks: products chosen per company, roles, photos, sale prices,
 * discount codes, website customer accounts, branding and web addresses.
 * Run against a server started with SEED_DEMO_DATA=true REQUIRE_2FA=off on a
 * FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/platform-test.mjs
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

async function registerCompany(owner, label, products) {
  const client = new Client();
  const email = `${label.toLowerCase()}-${RUN}@example.com`;
  const r = await client.post("/api/auth/register", { name: `${label} Owner`, email, password: strong(label), company: `${label} ${RUN}`, products });
  if (r.status !== 200) throw new Error(`register ${label}: ${r.text}`);
  const outbox = (await owner.get("/api/payouts")).json.outbox;
  const token = outbox.find((m) => m.toEmail === email)?.text.match(/token=([a-f0-9]{64})/)?.[1];
  await client.post("/api/verify-email", { token });
  await client.login(email, strong(label));
  return client;
}

async function main() {
  console.log(`Platform test → ${BASE}\n`);
  const owner = await new Client().login("owner@saledeck.io");
  const dana = await new Client().login("dana@saledeck.io");
  const ravi = await new Client().login("ravi@saledeck.io");
  const nadia = await new Client().login("nadia@saledeck.io");
  const lena = await new Client().login("lena@saledeck.io");
  const moses = await new Client().login("moses@saledeck.io");
  const eric = await new Client().login("eric@saledeck.io");
  const anon = new Client();

  /* ------------------------------------------------------------ */
  console.log("Each company gets the products it chose");
  const ikaze = await registerCompany(owner, "Ikaze", ["shop"]);
  const kfl = await registerCompany(owner, "KFL", ["logistics"]);
  let r = await ikaze.post("/api/products", { name: "Drill", sku: "DR-1", price: "80", cost: "50", stockQty: 5 });
  check("shop-only company can add products", r.status === 201, r.json);
  r = await ikaze.post("/api/vehicles", { name: "Van", plate: "IK 1", dailyRate: "100" });
  check("shop-only company can't add vehicles", r.status === 403 && r.json.code === "product_disabled", r.json);
  r = await kfl.post("/api/vehicles", { name: "KFL Truck", type: "truck", plate: `KFL ${RUN.slice(-4)}`, dailyRate: "200" });
  check("logistics-only company can add vehicles", r.status === 201, r.json);
  r = await kfl.post("/api/products", { name: "Drill", sku: "DR-1", price: "80", cost: "50", stockQty: 5 });
  check("logistics-only company can't add products", r.status === 403 && r.json.code === "product_disabled", r.json);
  r = await kfl.get("/dashboard");
  check("logistics-only home is the bookings board", redirectsTo(r, "/dashboard/bookings"), [r.status, r.headers.get("location")]);
  r = await kfl.get("/dashboard/products");
  check("logistics-only company can't open Products", redirects(r) && !r.text.includes("Add product"), r.status);
  r = await ikaze.get("/dashboard/fleet");
  check("shop-only company can't open Fleet", redirects(r) && !r.text.includes("Add vehicle"), r.status);
  r = await ikaze.get("/dashboard");
  check("sidebar shows the company's own name", r.status === 200 && r.text.includes(`Ikaze ${RUN}`) && r.text.includes("Online shop") && !r.text.includes(">Fleet<"), r.status);
  r = await ravi.patch("/api/org/products", { products: ["sales", "logistics", "shop"] });
  check("only the owner changes the products", r.status === 403, r.status);
  r = await ikaze.patch("/api/org/products", { products: [] });
  check("at least one product is required", r.status === 422, r.json);
  r = await ikaze.patch("/api/org/products", { products: ["shop", "logistics"] });
  check("owner adds Logistics later", r.status === 200, r.json);
  r = await ikaze.post("/api/vehicles", { name: "Ikaze Van", plate: `IKZ ${RUN.slice(-4)}`, dailyRate: "100" });
  check("…and can now add vehicles", r.status === 201, r.json);

  /* ------------------------------------------------------------ */
  console.log("\nRoles");
  const itekaVehicles = (await moses.get("/api/vehicles")).json.vehicles;
  const corolla = itekaVehicles.find((v) => v.name === "Toyota Corolla");
  r = await eric.get("/api/bookings");
  check("dispatcher sees bookings", r.status === 200 && r.json.bookings.length > 0, r.status);
  r = await eric.post("/api/bookings", { vehicleId: corolla.id, customerName: "Walk-in", customerPhone: "+250788000111", startAt: iso(60), endAt: iso(62) });
  check("dispatcher creates a booking", r.status === 201, r.json);
  const ericBooking = r.json?.booking;
  r = await eric.patch(`/api/vehicles/${corolla.id}`, { dailyRate: "1" });
  check("dispatcher can't change vehicle rates", r.status === 403, r.status);
  r = await eric.post("/api/media", { ownerType: "vehicle", ownerId: corolla.id, dataUrl: PNG });
  check("dispatcher can't change vehicle photos", r.status === 403, r.status);
  r = await eric.post("/api/storefront/discounts", { code: "ERIC1", value: 10 });
  check("dispatcher can't create discount codes", r.status === 403, r.status);
  r = await eric.patch("/api/team", { userId: 1, role: "admin" });
  check("dispatcher can't manage the team", r.status === 403, r.status);

  const nwProducts = (await nadia.get("/api/products")).json.products;
  const speaker = nwProducts.find((p) => p.stockQty >= 30 && p.salePriceCents == null) ?? nwProducts[0];
  r = await nadia.post("/api/storefront/discounts", { code: `nadia-${RUN}`, value: 5, appliesTo: "shop" });
  check("shop manager creates discount codes (normalised)", r.status === 201 && r.json.code.code === `NADIA-${RUN.toUpperCase()}`, r.json);
  r = await nadia.patch("/api/storefront/settings", { shopTagline: "Fresh deals every week" });
  check("shop manager edits shop settings", r.status === 200, r.json);
  r = await nadia.patch(`/api/products/${speaker.id}`, { name: speaker.name, sku: speaker.sku, price: speaker.priceCents / 100, cost: speaker.costCents / 100, salePrice: (speaker.priceCents * 2) / 100 });
  check("sale price above the regular price is refused", r.status === 422, r.json);
  const salePrice = Math.round(speaker.priceCents * 0.7);
  r = await nadia.patch(`/api/products/${speaker.id}`, { name: speaker.name, sku: speaker.sku, price: speaker.priceCents / 100, cost: speaker.costCents / 100, salePrice: salePrice / 100, saleEndsAt: iso(5) });
  check("shop manager puts a product on sale", r.status === 200 && r.json.product.salePriceCents === salePrice, r.json);
  r = await nadia.post("/api/purchases", { supplier: "X", items: [{ productId: speaker.id, quantity: 1, unitCost: "1" }] });
  check("shop manager can't receive stock", r.status === 403, r.status);
  r = await nadia.patch("/api/storefront/slug", { slug: `nadia-${RUN}` });
  check("shop manager can't change the web address (owner/admin only)", r.status === 403, r.status);
  r = await ravi.post("/api/storefront/discounts", { code: "RAVI1", value: 10 });
  check("sales staff can't create discount codes", r.status === 403, r.status);
  r = await dana.post("/api/team", { email: `disp-${RUN}@example.com`, name: "Wrong Role", role: "dispatcher" });
  check("a dispatcher can't be added to a company with no fleet", r.status === 422 && r.json.code === "role_mismatch", r.json);
  r = await moses.post("/api/team", { email: `disp-${RUN}@example.com`, name: "Second Dispatcher", role: "dispatcher" });
  check("…but can at a logistics company", r.status === 201 || r.status === 200, r.json);

  /* ------------------------------------------------------------ */
  console.log("\nPhotos");
  r = await ravi.post("/api/media", { ownerType: "product", ownerId: speaker.id, dataUrl: PNG, width: 1, height: 1 });
  check("staff upload a product photo", r.status === 201 && /\/api\/media\/\d+\?v=[\w-]+/.test(r.json.media.url), r.json);
  const photo = r.json.media;
  r = await anon.get(photo.url);
  check("photo is served by its signed URL", r.status === 200 && r.headers.get("content-type") === "image/png" && r.headers.get("x-content-type-options") === "nosniff" && r.buf[0] === 0x89, [r.status, r.headers.get("content-type")]);
  r = await anon.get(`/api/media/${photo.id}?v=forged`);
  check("forged photo signature is refused", r.status === 403 || r.status === 404, r.status);
  r = await anon.get(`/api/media/${photo.id + 1}${photo.url.slice(photo.url.indexOf("?"))}`);
  check("a signature can't be reused for another photo", r.status === 403 || r.status === 404, r.status);
  r = await dana.post("/api/media", { ownerType: "product", ownerId: speaker.id, dataUrl: FAKE_PNG });
  check("HTML dressed up as a PNG is rejected", r.status === 422, r.json);
  r = await lena.post("/api/media", { ownerType: "product", ownerId: speaker.id, dataUrl: PNG });
  check("other companies can't add photos to your products", r.status === 404, r.status);
  r = await lena.del(`/api/media/${photo.id}`);
  check("other companies can't delete your photos", r.status === 404, r.status);
  for (let i = 0; i < 5; i++) await dana.post("/api/media", { ownerType: "product", ownerId: speaker.id, dataUrl: PNG });
  r = await dana.post("/api/media", { ownerType: "product", ownerId: speaker.id, dataUrl: PNG });
  check("up to 6 photos per product", r.status === 409 && r.json.code === "limit", r.json);
  r = await dana.patch(`/api/media/${photo.id}`, {});
  check("make a photo the cover", r.status === 200, r.json);
  r = await anon.get("/shop/northwind");
  check("storefront shows the photo and the sale", r.status === 200 && r.text.includes(`/api/media/${photo.id}?v=`) && r.text.includes("Deals"), r.status);
  r = await dana.post("/api/media", { ownerType: "logo", dataUrl: PNG });
  check("owner uploads a logo", r.status === 201, r.json);
  r = await dana.get("/dashboard");
  const logoId = (await dana.get("/api/storefront/settings")).json?.settings?.logoMediaId;
  check("company logo shows in the workspace sidebar", r.status === 200 && /on Itekadeck/.test(r.text) && (logoId ? r.text.includes(`/api/media/${logoId}?v=`) : /\/api\/media\/\d+\?v=/.test(r.text)), [r.status, logoId]);

  /* ------------------------------------------------------------ */
  console.log("\nSale prices & discount codes");
  const order = (code, extra = {}, client = anon, qty = 1) =>
    client.post("/api/shop/northwind/order", { name: "Test Buyer", phone: "+250788999000", fulfilment: "pickup", items: [{ productId: speaker.id, quantity: qty }], code, ...extra });
  const taxed = (cents) => cents + Math.round((cents * 800) / 10000);
  r = await order();
  check("the shop charges the sale price (server-side)", r.status === 201 && r.json.totalCents === taxed(salePrice), [r.json, taxed(salePrice)]);
  r = await anon.post("/api/shop/northwind/discount", { code: "welcome10", items: [{ productId: speaker.id, quantity: 2 }] });
  check("code preview: WELCOME10 takes 10% off", r.status === 200 && r.json.discountCents === Math.round((salePrice * 2) / 10), r.json);
  r = await order("WELCOME10", {}, anon, 2);
  check("order with a code is discounted", r.status === 201 && r.json.totalCents === taxed(salePrice * 2 - Math.round((salePrice * 2) / 10)), r.json);
  r = await anon.post("/api/shop/northwind/discount", { code: "NOPE", items: [{ productId: speaker.id, quantity: 1 }] });
  check("unknown code is refused", r.status === 422 && r.json.code === "invalid_code", r.json);
  r = await anon.post("/api/shop/northwind/discount", { code: "BULK50", items: [{ productId: speaker.id, quantity: 1 }] });
  check("minimum order is enforced", r.status === 422 || speaker.priceCents * 0.7 >= 50000, r.json);
  r = await anon.get(`/api/shop/iteka-logistics/quote?vehicleId=${corolla.id}&start=${iso(70)}&end=${iso(72)}&withDriver=false&code=WELCOME10`);
  check("one company's code doesn't work at another", r.status === 200 && Boolean(r.json.codeError), r.json);
  r = await nadia.post("/api/storefront/discounts", { code: `ONCE${RUN}`, value: 50, appliesTo: "shop", maxUses: 1 });
  check("limited code created", r.status === 201, r.json);
  const results = await Promise.all(Array.from({ length: 6 }, () => order(`ONCE${RUN}`, {}, new Client())));
  const ok = results.filter((x) => x.status === 201).length;
  check("a 1-use code can't be used twice, even at the same moment", ok === 1 && results.every((x) => x.status === 201 || x.status === 409 || x.status === 422), results.map((x) => x.status));
  const codes = (await nadia.get("/api/storefront/discounts")).json.codes;
  check("…and its counter says 1", codes.find((c) => c.code === `ONCE${RUN}`.toUpperCase())?.usedCount === 1, codes.find((c) => c.code === `ONCE${RUN}`.toUpperCase()));

  const rav4 = itekaVehicles.find((v) => v.name === "Toyota RAV4");
  r = await anon.get(`/api/shop/iteka-logistics/quote?vehicleId=${rav4.id}&start=${iso(80)}&end=${iso(83)}&withDriver=false`);
  check("online hire uses the vehicle's sale rate", r.status === 200 && r.json.quote.totalCents === 3 * rav4.saleDailyRateCents, [r.json?.quote, rav4.saleDailyRateCents]);
  r = await anon.get(`/api/shop/iteka-logistics/quote?vehicleId=${rav4.id}&start=${iso(80)}&end=${iso(83)}&withDriver=false&code=WEEKLY15`);
  check("hire code minimum enforced", r.status === 200 && Boolean(r.json.codeError), r.json);
  r = await anon.get(`/api/shop/iteka-logistics/quote?vehicleId=${rav4.id}&start=${iso(80)}&end=${iso(83)}&withDriver=false&code=SAFARI20`);
  check("hire code takes 20% off the quote", r.status === 200 && r.json.quote.discountCents === Math.round(3 * rav4.saleDailyRateCents * 0.2), r.json);
  r = await anon.post("/api/shop/iteka-logistics/booking", { vehicleId: rav4.id, startAt: iso(80), endAt: iso(83), name: "Code Hirer", phone: "+250788777666", code: "SAFARI20" });
  check("booking request saved with the code's price", r.status === 201 && r.json.totalCents === 3 * rav4.saleDailyRateCents - Math.round(3 * rav4.saleDailyRateCents * 0.2), r.json);

  /* ------------------------------------------------------------ */
  console.log("\nWebsite customer accounts");
  const shopper = new Client();
  const email = `buyer-${RUN}@example.com`;
  r = await shopper.post("/api/shop/northwind/account", { action: "register", name: "Buyer One", email, phone: "+250788100200", password: "weak" });
  check("weak customer passwords are refused", r.status === 422, r.json);
  r = await shopper.post("/api/shop/northwind/account", { action: "register", name: "Buyer One", email, phone: "+250788100200", password: strong("nw") });
  check("customer creates an account on Northwind's site", r.status === 201 && r.json.customer.email === email, r.json);
  r = await shopper.post("/api/shop/northwind/account", { action: "register", name: "Buyer Again", email, password: strong("nw2") });
  check("one account per email per site", r.status === 409, r.status);
  r = await shopper.get("/api/shop/iteka-logistics/account");
  check("a Northwind account isn't signed in at Iteka", r.status === 200 && r.json.customer === null, r.json);
  r = await shopper.post("/api/shop/iteka-logistics/account", { action: "login", email, password: strong("nw") });
  check("…and can't sign in there", r.status === 401, r.status);
  r = await shopper.post("/api/shop/iteka-logistics/account", { action: "register", name: "Buyer One", email, password: strong("it") });
  check("the same person can open a separate Iteka account", r.status === 201, r.json);
  r = await order(undefined, {}, shopper);
  check("signed-in customer places an order", r.status === 201, r.json);
  const myRef = r.json.reference;
  r = await shopper.get("/api/shop/northwind/account");
  check("…which shows in their Northwind account", r.json.orders?.some((o) => o.reference === myRef && o.items.length === 1), r.json?.orders?.map((o) => o.reference));
  r = await shopper.get("/api/shop/iteka-logistics/account");
  check("…but not in their Iteka account", r.json.customer && !r.json.orders.some((o) => o.reference === myRef), r.json?.orders?.length);
  r = await shopper.get("/api/products");
  check("a customer login gives no access to the business workspace", r.status === 401, r.status);
  r = await dana.get("/api/shop/northwind/account");
  check("a staff login isn't a customer login", r.json.customer === null, r.json);
  const customersList = (await dana.get("/api/customers")).json.customers;
  check("new website customers join the company's customer list", customersList.some((c) => c.email === email), customersList.length);
  r = await shopper.post("/api/shop/iteka-logistics/account", { action: "logout" });
  r = await shopper.get("/api/shop/northwind/account");
  check("signing out of one site keeps you signed in to the other", r.json.customer?.email === email, r.json);

  const amani = new Client();
  r = await amani.post("/api/shop/iteka-logistics/account", { action: "login", email: "amani@example.com", password: PASSWORD });
  check("demo customer signs in at Iteka", r.status === 200, r.json);
  const mine = (await amani.get("/api/shop/iteka-logistics/account")).json;
  check("…and sees their own bookings", mine.bookings?.length > 0, mine.bookings?.length);
  const otherBooking = ericBooking?.id;
  r = await amani.post("/api/shop/iteka-logistics/account", { action: "cancel_booking", bookingId: otherBooking });
  check("a customer can't cancel someone else's booking", r.status === 404, r.status);
  const request = mine.bookings.find((b) => b.status === "request");
  if (request) {
    r = await amani.post("/api/shop/iteka-logistics/account", { action: "cancel_booking", bookingId: request.id });
    check("customer cancels their own booking request", r.status === 200, r.json);
  }
  const confirmed = mine.bookings.find((b) => b.status === "confirmed" || b.status === "completed");
  if (confirmed) {
    r = await amani.post("/api/shop/iteka-logistics/account", { action: "cancel_booking", bookingId: confirmed.id });
    check("confirmed bookings can't be cancelled online", r.status === 409, r.json);
  }

  r = await anon.post("/api/shop/northwind/account", { action: "forgot", email: `nobody-${RUN}@example.com` });
  const unknownReply = r.json;
  r = await anon.post("/api/shop/northwind/account", { action: "forgot", email });
  check("reset reply doesn't reveal whether an email has an account", r.status === 200 && JSON.stringify(r.json) === JSON.stringify(unknownReply), [r.json, unknownReply]);
  const mail = (await owner.get("/api/payouts")).json.outbox.find((m) => m.toEmail === email && /reset=/.test(m.text));
  const token = mail ? decodeURIComponent(mail.text.match(/reset=([\w%-]+)/)[1]) : null;
  check("reset link emailed for that site", Boolean(token) && mail.text.includes("/shop/northwind/account"), mail?.subject);
  r = await anon.post("/api/shop/northwind/account", { action: "reset", token, password: strong("new") });
  check("customer sets a new password", r.status === 200, r.json);
  r = await anon.post("/api/shop/northwind/account", { action: "reset", token, password: strong("again") });
  check("reset links work once", r.status >= 400, r.status);
  r = await new Client().post("/api/shop/northwind/account", { action: "login", email, password: strong("nw") });
  check("old password stops working", r.status === 401, r.status);
  r = await shopper.get("/api/shop/northwind/account");
  check("a reset signs out other sessions", r.json.customer === null, r.json);
  r = await new Client().post("/api/shop/northwind/account", { action: "login", email, password: strong("new") });
  check("new password works", r.status === 200, r.status);

  /* ------------------------------------------------------------ */
  console.log("\nBranding & web address");
  r = await dana.patch("/api/storefront/settings", { brandColor: "red;}body{display:none" });
  check("brand colour must be a hex colour", r.status === 422, r.json);
  r = await dana.patch("/api/storefront/settings", { brandColor: "#be123c", shopHeadline: "Northwind — pro gear", shopAbout: "Family-run since 2014." });
  check("owner sets colour, headline and about", r.status === 200, r.json);
  r = await anon.get("/shop/northwind");
  check("storefront uses the brand", r.text.includes("#be123c") && r.text.includes("Northwind — pro gear") && r.text.includes("Family-run since 2014."), r.status);
  r = await dana.patch("/api/storefront/slug", { slug: "admin" });
  check("reserved addresses are refused", r.status === 422, r.json);
  r = await dana.patch("/api/storefront/slug", { slug: "iteka-logistics" });
  check("another company's address is refused", r.status === 409, r.json);
  r = await dana.patch("/api/storefront/slug", { slug: `northwind-${RUN}` });
  check("owner changes the web address", r.status === 200, r.json);
  r = await anon.get(`/shop/northwind-${RUN}`);
  const r2 = await anon.get("/shop/northwind");
  check("the shop moves to the new address", r.status === 200 && !isNotFound(r) && isNotFound(r2), [r.status, r2.status]);
  await dana.patch("/api/storefront/slug", { slug: "northwind" });
  r = await anon.get("/shop/kigali-electronics");
  check("a sales-only company has no public site", isNotFound(r), r.status);
  r = await anon.get("/shop/iteka-logistics/account");
  check("customer account page is served on each site", r.status === 200 && !isNotFound(r), r.status);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
