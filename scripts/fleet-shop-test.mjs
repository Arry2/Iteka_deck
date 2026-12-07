#!/usr/bin/env node
/**
 * Fleet, bookings and online-shop checks. Run against a server started with
 * SEED_DEMO_DATA=true REQUIRE_2FA=off on a FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/fleet-shop-test.mjs
 */
const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const PASSWORD = "password123";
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
  constructor(ip) {
    this.cookies = new Map();
    this.ip = ip ?? `10.60.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;
  }
  async req(method, path, body, extra = {}) {
    const headers = { "x-forwarded-for": this.ip, ...extra };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(";");
      const [k, ...v] = pair.split("=");
      if (/expires=Thu, 01 Jan 1970/i.test(raw)) this.cookies.delete(k.trim());
      else this.cookies.set(k.trim(), v.join("="));
    }
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* html */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  get(p, h) { return this.req("GET", p, undefined, h); }
  post(p, b, h) { return this.req("POST", p, b ?? {}, h); }
  patch(p, b) { return this.req("PATCH", p, b ?? {}); }
  del(p) { return this.req("DELETE", p); }
  async login(email) {
    const r = await this.post("/api/auth/login", { email, password: PASSWORD });
    if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${r.text}`);
    return this;
  }
}
const iso = (daysFromNow, hour = 9) => {
  const d = new Date(Date.now() + daysFromNow * 86400000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};

async function main() {
  console.log(`Fleet & shop test → ${BASE}\n`);
  const moses = await new Client().login("moses@saledeck.io");
  const dana = await new Client().login("dana@saledeck.io");
  const ravi = await new Client().login("ravi@saledeck.io");
  const lena = await new Client().login("lena@saledeck.io");
  const owner = await new Client().login("owner@saledeck.io");

  console.log("Demo accounts see only their own company");
  const counts = {};
  for (const [name, c] of Object.entries({ owner, dana, ravi, lena, moses })) {
    const p = await c.get("/api/products");
    const v = await c.get("/api/vehicles");
    counts[name] = { products: p.json?.products?.length ?? p.status, vehicles: v.json?.vehicles?.length ?? v.status };
  }
  check("platform owner sees no company data", counts.owner.products === 0 || counts.owner.products === 403, counts.owner);
  check("Northwind owner and staff see Northwind only", counts.dana.products === 20 && counts.ravi.products === 20 && counts.dana.vehicles === 0, counts);
  check("Kigali sees its own 6 products", counts.lena.products === 6 && counts.lena.vehicles === 0, counts.lena);
  check("Iteka Logistics sees its 10 vehicles and no products", counts.moses.vehicles === 10 && counts.moses.products === 0, counts.moses);

  console.log("\nFleet");
  const vehicles = (await moses.get("/api/vehicles")).json.vehicles;
  const corolla = vehicles.find((v) => v.name === "Toyota Corolla");
  const fortuner = vehicles.find((v) => v.status === "maintenance");
  let r = await moses.post("/api/vehicles", { name: "Test Van", type: "van", plate: "rzz 001 t", dailyRate: "50000" });
  check("owner adds a vehicle (plate normalised)", r.status === 201 && r.json.vehicle.plate === "RZZ 001 T", r.json);
  const testVan = r.json.vehicle;
  r = await moses.post("/api/vehicles", { name: "Dup", plate: "RZZ 001 T", dailyRate: "1" });
  check("duplicate plate refused", r.status === 409, r.json);
  r = await ravi.post("/api/vehicles", { name: "Nope", plate: "X1", dailyRate: "1" });
  check("staff can't add vehicles", r.status === 403, r.status);
  r = await dana.patch(`/api/vehicles/${corolla.id}`, { name: "Hijack", plate: "H1" });
  check("other companies can't edit a vehicle", r.status === 404 || r.status === 403, r.status);
  r = await lena.post("/api/vehicles", { name: "Kigali car 0", plate: "KG 0", dailyRate: "30000" });
  check("a company without Logistics can't add vehicles", r.status === 403 && r.json.code === "product_disabled", r.json);
  r = await lena.req("PATCH", "/api/org/products", { products: ["sales", "logistics", "shop"] });
  check("owner adds Logistics + Shop to their platform", r.status === 200, r.json);
  for (let i = 1; i <= 3; i++) await lena.post("/api/vehicles", { name: `Kigali car ${i}`, plate: `KG ${i}`, dailyRate: "30000" });
  r = await lena.post("/api/vehicles", { name: "Kigali car 4", plate: "KG 4", dailyRate: "30000" });
  check("free plan stops at 3 vehicles", r.status === 402 && r.json.code === "plan_limit", r.json);

  console.log("\nBookings");
  const base = { vehicleId: testVan.id, customerName: "Test Customer", customerPhone: "+250788123456" };
  r = await moses.get(`/api/bookings/availability?vehicleId=${testVan.id}&start=${iso(40)}&end=${iso(43)}&withDriver=false`);
  check("live quote: 3 days × rate", r.status === 200 && r.json.available && r.json.quote.days === 3 && r.json.quote.totalCents === 3 * 5000000, r.json);
  r = await moses.post("/api/bookings", { ...base, startAt: iso(40), endAt: iso(43) });
  check("booking created and priced on the server", r.status === 201 && r.json.booking.totalCents === 15000000 && r.json.booking.reference.startsWith("BK-"), r.json);
  const booking = r.json.booking;
  r = await moses.post("/api/bookings", { ...base, startAt: iso(42), endAt: iso(45) });
  check("overlapping booking refused", r.status === 409 && r.json.code === "double_booking", r.json);
  r = await moses.post("/api/bookings", { ...base, startAt: iso(43), endAt: iso(44) });
  check("back-to-back booking allowed (return = next pick-up)", r.status === 201, r.json);
  const race = await Promise.all([1, 2, 3, 4].map(() => moses.post("/api/bookings", { ...base, startAt: iso(60), endAt: iso(62) })));
  check("4 simultaneous bookings for one slot → exactly 1 succeeds", race.filter((x) => x.status === 201).length === 1 && race.filter((x) => x.status === 409).length === 3, race.map((x) => x.status));
  r = await moses.post("/api/bookings", { ...base, vehicleId: fortuner.id, startAt: iso(50), endAt: iso(51) });
  check("vehicle in maintenance can't be booked", r.status === 409, r.json);
  r = await moses.post("/api/bookings", { ...base, startAt: iso(70), endAt: iso(69) });
  check("return before pick-up refused", r.status === 422, r.json);
  r = await moses.post("/api/bookings", { ...base, startAt: iso(80), endAt: iso(82), withDriver: true, discount: "10000" });
  check("driver and discount priced", r.status === 201 && r.json.booking.driverCents === 0 && r.json.booking.discountCents === 1000000, r.json);
  r = await moses.patch(`/api/bookings/${booking.id}`, { status: "completed" });
  check("can't jump confirmed → completed", r.status === 409 && r.json.code === "invalid_transition", r.json);
  r = await moses.patch(`/api/bookings/${booking.id}`, { status: "active" });
  const r2 = await moses.patch(`/api/bookings/${booking.id}`, { status: "completed", paymentStatus: "paid", paid: "150000" });
  check("start hire → vehicle returned, paid", r.status === 200 && r2.status === 200 && r2.json.booking.status === "completed" && r2.json.booking.paidCents === 15000000, [r.status, r2.json]);
  r = await moses.patch(`/api/bookings/${booking.id}`, { startAt: iso(41) });
  check("completed bookings are locked", r.status === 409, r.json);
  r = await moses.del(`/api/bookings/${booking.id}`);
  check("completed bookings can't be deleted", r.status === 409, r.status);
  r = await moses.del(`/api/vehicles/${testVan.id}`);
  check("vehicle with bookings can't be deleted (retire instead)", r.status === 409 && r.json.code === "in_use", r.json);
  r = await dana.get("/api/bookings");
  check("other companies see none of the bookings", r.status === 200 && r.json.bookings.length === 0, r.json?.bookings?.length);
  r = await dana.patch(`/api/bookings/${booking.id}`, { status: "cancelled" });
  check("other companies can't change a booking", r.status === 404 || r.status === 403, r.status);

  console.log("\nPublic shop pages");
  const anon = new Client();
  r = await anon.get("/shop/northwind");
  check("Northwind shop is public", r.status === 200 && r.text.includes("Braided Lightning Cable"), r.status);
  check("shop never sends cost prices", !r.text.includes("costCents") && !r.text.includes("stockQty"), "leak");
  r = await anon.get("/shop/iteka-logistics");
  check("Iteka hire page lists vehicles", r.status === 200 && r.text.includes("Land Cruiser Prado") && !r.text.includes("Toyota Fortuner"), r.status);
  r = await anon.get("/shop/kigali-electronics");
  check("free-plan company has no public shop", r.status === 404 || r.text.includes("could not be found") || r.text.includes("404"), r.status);
  r = await anon.get("/shop/does-not-exist");
  check("unknown shop → 404", r.status === 404 || r.text.includes("404"), r.status);

  console.log("\nPublic orders");
  const products = (await dana.get("/api/products")).json.products;
  const cable = products.find((p) => p.name === "Braided Lightning Cable 2m");
  const before = cable.stockQty;
  const buyer = new Client();
  const order = { name: "Online Buyer", phone: "+250 788 999 001", email: "buyer@example.com", fulfilment: "delivery", address: "KN 5 Rd, Kigali", payment: "cash" };
  r = await buyer.post("/api/shop/northwind/order", { ...order, items: [{ productId: cable.id, quantity: 2, priceCents: 1 }] });
  const expected = Math.round(2 * cable.priceCents * 1.08);
  check("order placed; prices come from the server (tampering ignored)", r.status === 201 && r.json.reference.startsWith("WEB-") && r.json.totalCents === expected, [r.json, expected]);
  const ref = r.json?.reference;
  const after = (await dana.get("/api/products")).json.products.find((p) => p.id === cable.id).stockQty;
  check("order reserves stock", after === before - 2, [before, after]);
  r = await dana.get("/api/sales");
  const sale = r.json.sales.find((s) => s.reference === ref);
  check("order appears in Sales as a pending online sale", sale && sale.status === "pending" && sale.channel === "online" && sale.deliveryAddress === "KN 5 Rd, Kigali", sale);
  r = await new Client().post("/api/shop/northwind/order", { ...order, items: [{ productId: cable.id, quantity: 100000 }] });
  check("absurd quantities refused (max 100 per item)", r.status === 422, r.json);
  const scarce = products.filter((p) => p.stockQty > 0 && p.stockQty < 100).sort((a, b) => a.stockQty - b.stockQty)[0];
  r = await new Client().post("/api/shop/northwind/order", { ...order, items: [{ productId: scarce.id, quantity: scarce.stockQty + 1 }] });
  check("more than in stock refused with how many are left", r.status === 409 && r.json.code === "insufficient_stock" && r.json.error.includes(String(scarce.stockQty)), r.json);
  const kigaliProduct = (await lena.get("/api/products")).json.products[0];
  r = await new Client().post("/api/shop/northwind/order", { ...order, items: [{ productId: kigaliProduct.id, quantity: 1 }] });
  check("another company's product id refused", r.status === 409 && r.json.code === "stale_cart", r.json);
  r = await new Client().post("/api/shop/northwind/order", { ...order, website: "http://spam", items: [{ productId: cable.id, quantity: 1 }] });
  check("bots filling the hidden field are refused", r.status === 422, r.status);
  r = await new Client().post("/api/shop/northwind/order", { ...order, phone: "abc", items: [{ productId: cable.id, quantity: 1 }] });
  check("invalid phone refused", r.status === 422, r.json);
  r = await new Client().post("/api/shop/northwind/order", { ...order, items: [{ productId: cable.id, quantity: 1 }] }, { origin: "https://evil.example" });
  check("cross-site order blocked", r.status === 403, r.status);
  const flood = new Client("10.99.99.99");
  let last;
  for (let i = 0; i < 9; i++) last = await flood.post("/api/shop/northwind/order", { ...order, items: [{ productId: cable.id, quantity: 1 }] });
  check("9th order from one IP within an hour is rate-limited", last.status === 429, last.status);

  console.log("\nPublic hire requests");
  const prado = vehicles.find((v) => v.name === "Land Cruiser Prado");
  const visitor = new Client();
  r = await visitor.get(`/api/shop/iteka-logistics/quote?vehicleId=${prado.id}&start=${iso(90)}&end=${iso(92)}&withDriver=true`);
  check("public quote with driver", r.status === 200 && r.json.quote.totalCents === 2 * (prado.dailyRateCents + prado.driverDailyCents) && r.json.available, r.json);
  check("public quote reveals no booking details", !JSON.stringify(r.json).includes("reference"), r.json);
  r = await visitor.post("/api/shop/iteka-logistics/booking", { vehicleId: prado.id, startAt: iso(90), endAt: iso(92), withDriver: true, name: "Visitor", phone: "+250788000555" });
  check("hire request created", r.status === 201 && r.json.reference.startsWith("BK-"), r.json);
  const reqRef = r.json?.reference;
  r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleId: prado.id, startAt: iso(91), endAt: iso(93), name: "Second", phone: "+250788000556" });
  check("overlapping public request refused", r.status === 409, r.json);
  r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleId: prado.id, startAt: iso(-3), endAt: iso(-1), name: "Past", phone: "+250788000557" });
  check("past dates refused", r.status === 422, r.json);
  r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleId: fortuner.id, startAt: iso(95), endAt: iso(96), name: "X", phone: "+250788000558" });
  check("vehicle in maintenance can't be requested", r.status === 409 || r.status === 404, r.json);
  r = await new Client().post("/api/shop/northwind/booking", { vehicleId: prado.id, startAt: iso(95), endAt: iso(96), name: "X", phone: "+250788000559" });
  check("shop without hire switched on refuses requests", r.status === 404, r.status);
  r = await moses.get("/api/bookings");
  const req = r.json.bookings.find((b) => b.reference === reqRef);
  check("request appears in Bookings as 'request' from online", req && req.status === "request" && req.channel === "online", req);
  r = await owner.get("/api/payouts");
  const outbox = r.json?.outbox ?? [];
  check("staff are emailed about new orders and requests", outbox.some((m) => m.subject?.includes(ref)) && outbox.some((m) => m.subject?.includes(reqRef)), outbox.map((m) => m.subject).slice(0, 6));

  console.log("\nShop switches");
  r = await ravi.req("PATCH", "/api/storefront/settings", { shopEnabled: false });
  check("staff can't change shop settings", r.status === 403, r.status);
  r = await dana.req("PATCH", "/api/storefront/settings", { shopEnabled: false });
  check("owner switches the shop off", r.status === 200 && r.json.shopEnabled === false, r.json);
  r = await anon.get("/shop/northwind");
  check("switched-off shop disappears", r.status === 404 || r.text.includes("404"), r.status);
  r = await lena.req("PATCH", "/api/storefront/settings", { shopEnabled: true });
  check("free plan can't switch a shop on", r.status === 402, r.status);
  await dana.req("PATCH", "/api/storefront/settings", { shopEnabled: true });
  r = await dana.post("/api/storefront/publish", { kind: "product", ids: [cable.id], published: false });
  const page = await anon.get("/shop/northwind");
  check("unlisted product disappears from the shop", r.status === 200 && !page.text.includes("Braided Lightning Cable"), r.status);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log("Failed:\n - " + failures.join("\n - "));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
