#!/usr/bin/env node
/**
 * 2.10 checks: date rules, part payments, proofs of payment, balance
 * reminders and the grouped vehicle listing. Run against a server started with
 * SEED_DEMO_DATA=true REQUIRE_2FA=off on a FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/payments-test.mjs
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


const CRON = process.env.CRON_SECRET ?? "test-cron-secret-0123456789";
const inMin = (m) => new Date(Date.now() + m * 60000).toISOString();

async function main() {
  console.log(`Payments & dates test → ${BASE}\n`);
  const moses = await new Client().login("moses@saledeck.io");
  const dana = await new Client().login("dana@saledeck.io");
  const lena = await new Client().login("lena@saledeck.io");
  const owner = await new Client().login("owner@saledeck.io");
  const vehicles = (await moses.get("/api/vehicles")).json.vehicles;
  const prado = vehicles.find((v) => v.name === "Land Cruiser Prado");
  const products = (await dana.get("/api/products")).json.products;
  const cable = products.find((p) => p.name === "Braided Lightning Cable 2m");

  console.log("Autofill never blocks a request");
  let r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleId: prado.id, startAt: iso(120), endAt: iso(121), name: "Autofill", phone: "+250785193454", website: "https://autofilled.example" });
  check("a browser-autofilled 'website' field no longer blocks a real request", r.status === 201, r.json);
  r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleId: prado.id, startAt: iso(125), endAt: iso(126), name: "Autofill 2", phone: "+250785193454", hpx: "x", zq_hpx: "y", company: "z" });
  check("any extra field a phone or password manager adds is ignored", r.status === 201, r.json);

  console.log("\nDate rules");
  r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleId: prado.id, startAt: iso(400), endAt: iso(402), name: "Far", phone: "+250785193454" });
  check("website: more than a year ahead refused", r.status === 422, r.json);
  r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleId: prado.id, startAt: inMin(-180), endAt: iso(1), name: "Late", phone: "+250785193454" });
  check("website: pick-up 3 hours ago refused", r.status === 422, r.json);
  r = await new Client().get(`/api/shop/iteka-logistics/quote?vehicleId=${prado.id}&start=${iso(-2)}&end=${iso(1)}`);
  check("website quote: past dates refused", r.status === 422, r.json);
  const base = { customerName: "Walk In", customerPhone: "+250785193454" };
  const free = (await moses.post("/api/vehicles", { name: "Morning Van", type: "van", plate: "MRN 001", dailyRate: "40000" })).json.vehicle;
  r = await moses.post("/api/bookings", { ...base, vehicleId: free.id, startAt: inMin(-12 * 60), endAt: iso(2) });
  check("staff: recording a hire that started this morning is allowed", r.status === 201, r.json);
  const morning = r.json?.booking;
  r = await moses.post("/api/bookings", { ...base, vehicleId: free.id, startAt: iso(-5), endAt: iso(-4) });
  check("staff: a hire days in the past refused", r.status === 422, r.json);
  r = await moses.post("/api/bookings", { ...base, vehicleId: free.id, startAt: iso(-20), endAt: iso(-18), status: "completed" });
  check("staff: writing up a finished hire from weeks ago is allowed", r.status === 201, r.json);
  r = await moses.post("/api/bookings", { ...base, vehicleId: free.id, startAt: iso(10), endAt: iso(12), status: "active" });
  check("staff: an 'on hire' booking can't start in the future", r.status === 422, r.json);
  r = await dana.post("/api/sales", { items: [{ productId: cable.id, quantity: 1 }], soldAt: iso(3) });
  check("sales can't be dated in the future", r.status === 422, r.json);
  r = await dana.post("/api/sales", { items: [{ productId: cable.id, quantity: 1 }], soldAt: iso(-3) });
  check("sales can't be dated in the past either", r.status === 422 && r.json?.code === "date_locked", r.json);
  r = await dana.post("/api/sales", { items: [{ productId: cable.id, quantity: 1 }], soldAt: new Date().toISOString() });
  const dated = r.json?.sale;
  check("a sale sent with today's date is recorded", r.status === 201 && !!dated, r.json);
  check("its time is the server's clock", dated && Math.abs(new Date(dated.soldAt).getTime() - Date.now()) < 120_000, dated?.soldAt);
  r = await dana.patch(`/api/sales/${dated?.id}`, { soldAt: iso(-10) });
  check("editing can't move a sale to another day", r.status === 422 && r.json?.code === "date_locked", r.json);
  r = await dana.patch(`/api/sales/${dated?.id}`, { notes: "date stays" });
  check("editing other fields keeps the original date", r.status === 200 && r.json?.sale?.soldAt === dated?.soldAt, r.json?.sale?.soldAt);
  r = await dana.post("/api/purchases", { supplierName: "Backdate Supplier", status: "ordered", purchasedAt: iso(-7), items: [{ productId: cable.id, quantity: 1, unitCostCents: 100 }] });
  check("purchases can't be dated in the past", r.status === 422 && r.json?.code === "date_locked", r.json);
  r = await dana.post("/api/purchases", { supplierName: "Today Supplier", status: "ordered", items: [{ productId: cable.id, quantity: 1, unitCostCents: 100 }] });
  const bought = r.json?.purchase;
  check("a purchase is dated today", r.status === 201 && bought && Math.abs(new Date(bought.purchasedAt).getTime() - Date.now()) < 120_000, r.json);
  r = await dana.patch(`/api/purchases/${bought?.id}`, { purchasedAt: iso(-2) });
  check("editing can't move a purchase to another day", r.status === 422 && r.json?.code === "date_locked", r.json);
  r = await dana.post("/api/storefront/discounts", { code: "OLDCODE", kind: "percent", value: 10, endsAt: "2020-01-01" });
  check("discount code with an end date in the past refused", r.status === 422, r.json);
  const today = new Date().toISOString().slice(0, 10);
  r = await dana.post("/api/storefront/discounts", { code: `TODAY${Date.now() % 100000}`, kind: "percent", value: 10, endsAt: today });
  check("discount code ending today works until the end of today", r.status === 201 || r.status === 200, r.json);

  console.log("\nProof of payment (guest order)");
  const buyer = new Client();
  r = await buyer.post("/api/shop/northwind/order", { name: "Proof Buyer", phone: "+250785193454", email: "proof.buyer@example.com", fulfilment: "delivery", address: "KN 1", payment: "momo", items: [{ productId: cable.id, quantity: 2 }] });
  check("order placed and returns a proof link token", r.status === 201 && typeof r.json.proofToken === "string", r.json);
  const order = r.json;
  const half = Math.floor(order.totalCents / 2);
  const amt = (c) => (c / 100).toFixed(2);
  r = await new Client().post("/api/shop/northwind/payment-proof", { kind: "order", reference: order.reference, amount: amt(half), message: "Paid" });
  check("no token and not signed in → not found", r.status === 404, r.json);
  r = await new Client().post("/api/shop/northwind/payment-proof", { kind: "order", reference: order.reference, token: order.proofToken.slice(0, -2) + "xx", amount: amt(half), message: "Paid" });
  check("tampered token → not found", r.status === 404, r.json);
  r = await buyer.post("/api/shop/northwind/payment-proof", { kind: "order", reference: order.reference, token: order.proofToken, amount: amt(half) });
  check("proof needs a photo, a message or a transaction ID", r.status === 422, r.json);
  r = await buyer.post("/api/shop/northwind/payment-proof", { kind: "order", reference: order.reference, token: order.proofToken, amount: amt(order.totalCents + 100), message: "x" });
  check("proof above the balance refused", r.status === 422, r.json);
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  r = await buyer.post("/api/shop/northwind/payment-proof", { kind: "order", reference: order.reference, token: order.proofToken, amount: amt(half), method: "mobile_money", transactionRef: "MP240101.1234", message: "You have sent RWF to NORTHWIND. TxID MP240101.1234", photo: png });
  check("guest sends half with receipt photo and pasted message", r.status === 201 && r.json.proof.status === "pending", r.json);
  const proofId = r.json?.proof?.id;
  r = await dana.get("/api/payment-proofs");
  const listed = r.json?.proofs?.find((p) => p.id === proofId);
  check("staff see it with the receipt and the order's balance", listed && listed.photoUrl && listed.message?.includes("TxID") && listed.source?.balanceCents === order.totalCents, listed);
  r = await lena.get("/api/payment-proofs");
  check("other companies don't see it", r.status === 403 || !(r.json?.proofs ?? []).some((p) => p.id === proofId), r.json?.proofs?.length);
  r = await lena.req("PATCH", `/api/payment-proofs/${proofId}`, { action: "approve" });
  check("other companies can't approve it", r.status === 404 || r.status === 403, r.status);
  r = await dana.req("PATCH", `/api/payment-proofs/${proofId}`, { action: "approve", amount: amt(half) });
  check("owner approves", r.status === 200, r.json);
  r = await dana.req("PATCH", `/api/payment-proofs/${proofId}`, { action: "approve", amount: amt(half) });
  check("approving twice does nothing", r.status === 409 || r.status === 422, r.json);
  let sale = (await dana.get("/api/sales")).json.sales.find((s) => s.reference === order.reference);
  check("order shows half paid and is still waiting for delivery", sale.paidCents === half && sale.status === "pending", sale && { paid: sale.paidCents, status: sale.status });

  r = await buyer.post("/api/shop/northwind/payment-proof", { kind: "order", reference: order.reference, token: order.proofToken, amount: amt(order.totalCents - half), transactionRef: "FAKE-1" });
  const second = r.json?.proof?.id;
  r = await dana.req("PATCH", `/api/payment-proofs/${second}`, { action: "reject" });
  check("rejecting needs a reason for the customer", r.status === 422, r.json);
  r = await dana.req("PATCH", `/api/payment-proofs/${second}`, { action: "reject", note: "No payment with this ID reached us." });
  check("rejected with a reason", r.status === 200, r.json);
  r = await dana.post("/api/payments", { sourceType: "sale", sourceId: sale.id, amount: amt(order.totalCents - half), method: "cash" });
  check("staff record the rest → nothing due", r.status === 201 && r.json.balanceCents === 0 && r.json.state === "paid", r.json);
  r = await dana.post("/api/payments", { sourceType: "sale", sourceId: sale.id, amount: "1", method: "cash" });
  check("can't record money on a fully paid order", r.status === 409 || r.status === 422, r.json);
  sale = (await dana.get("/api/sales")).json.sales.find((s) => s.reference === order.reference);
  check("an online order isn't marked delivered just because it's paid", sale.status === "pending" && sale.paidCents === order.totalCents, sale.status);
  r = await dana.get(`/api/payments?sourceType=sale&sourceId=${sale.id}`);
  check("payment history lists both payments", r.json?.payments?.length === 2, r.json);

  console.log("\nWalk-in sale paid in two parts");
  r = await dana.post("/api/sales", { items: [{ productId: cable.id, quantity: 1 }], status: "pending" });
  const walk = r.json?.sale;
  r = await dana.post("/api/payments", { sourceType: "sale", sourceId: walk.id, amount: amt(Math.floor(walk.totalCents / 2)) });
  check("first part recorded, balance remains", r.status === 201 && r.json.state === "partial" && r.json.balanceCents > 0, r.json);
  r = await dana.post("/api/payments", { sourceType: "sale", sourceId: walk.id, amount: amt(r.json.balanceCents) });
  const walkNow = (await dana.get("/api/sales")).json.sales.find((s) => s.id === walk.id);
  check("second part completes it and the sale becomes paid", r.status === 201 && walkNow.status === "paid", walkNow?.status);

  console.log("\nBalance reminders");
  r = await moses.post("/api/bookings", { ...base, customerEmail: "half.payer@example.com", vehicleId: prado.id, startAt: iso(150), endAt: iso(152), paymentStatus: "partial", paid: "10000" });
  check("hire booked with a part payment", r.status === 201 && r.json.booking.paymentStatus === "partial" && r.json.booking.paidCents === 1000000, r.json);
  const halfHire = r.json?.booking;
  const cron = (h) => new Client().get("/api/cron/reminders", { authorization: `Bearer ${h}` });
  r = await cron("wrong-secret-wrong-secret");
  check("reminder job needs the secret", r.status === 404, r.status);
  r = await cron(CRON);
  check("reminder job runs", r.status === 200, r.json);
  const outbox = async () => (await owner.get("/api/payouts")).json?.outbox ?? [];
  let mails = (await outbox()).filter((m) => m.subject?.includes("Balance due") && m.subject?.includes(halfHire.reference));
  check("customer gets a 'balance due' email", mails.length === 1, mails.map((m) => m.subject));
  await cron(CRON);
  mails = (await outbox()).filter((m) => m.subject?.includes("Balance due") && m.subject?.includes(halfHire.reference));
  check("not sent again the same day", mails.length === 1, mails.length);
  const paidMail = (await outbox()).some((m) => m.subject?.includes(order.reference) && /pay/i.test(m.subject));
  check("guest was emailed about their payment", paidMail, (await outbox()).map((m) => m.subject).slice(0, 8));

  console.log("\nIdentical vehicles listed once");
  const twins = [];
  for (const plate of ["TWN 001", "TWN 002"]) {
    r = await moses.post("/api/vehicles", { name: "Twin Coaster", type: "bus", plate, dailyRate: "90000" });
    twins.push(r.json.vehicle);
  }
  await moses.post("/api/storefront/publish", { kind: "vehicle", ids: twins.map((t) => t.id), published: true });
  let page = await new Client().get("/shop/iteka-logistics");
  check("two identical buses show as one listing, 2 of 2 free", page.text.includes("2 of 2 available now") && page.text.split("Twin Coaster").length >= 2, page.status);
  r = await moses.post("/api/bookings", { ...base, vehicleId: twins[0].id, startAt: inMin(-60), endAt: iso(3) });
  check("one is out on hire", r.status === 201, r.json);
  page = await new Client().get("/shop/iteka-logistics");
  check("listing now says 1 of 2 available", page.text.includes("1 of 2 available now"), null);
  const ids = twins.map((t) => t.id).join(",");
  r = await new Client().get(`/api/shop/iteka-logistics/quote?vehicleIds=${ids}&start=${inMin(-30)}&end=${iso(1)}`);
  check("quote over the group finds the free one", r.status === 200 && r.json.available && r.json.freeUnits === 1 && r.json.units === 2, r.json);
  r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleIds: twins.map((t) => t.id), startAt: inMin(-30), endAt: iso(1), name: "Group", phone: "+250785193454" });
  check("booking over the group takes the free unit", r.status === 201, r.json);
  r = await new Client().post("/api/shop/iteka-logistics/booking", { vehicleIds: twins.map((t) => t.id), startAt: inMin(-20), endAt: iso(1), name: "Group 2", phone: "+250785193454" });
  check("when all are taken the request is refused without other customers' details", r.status === 409 && !String(r.json?.error).includes("BK-"), r.json);
  page = await new Client().get("/shop/iteka-logistics");
  check("listing shows 'hired' and when the next one is free", page.text.includes("All 2 hired") && page.text.includes("next free"), null);
  check("shop shows how many of each product are in stock", (await new Client().get("/shop/northwind")).text.includes("in stock"), null);
  if (morning) await moses.patch(`/api/bookings/${morning.id}`, { status: "cancelled" });

  console.log("\nTracking without an account");
  const guest = new Client();
  r = await guest.post("/api/shop/northwind/order", { name: "Track Guest", phone: "+250 785 193 454", email: "track.guest@example.com", fulfilment: "pickup", payment: "cash", items: [{ productId: cable.id, quantity: 1 }] });
  const tracked = r.json;
  check("guest order placed", r.status === 201 && tracked.proofToken, r.json);
  r = await new Client().get(`/api/shop/northwind/track?ref=${tracked.reference}&t=${tracked.proofToken}`);
  check("tracking link shows the order, status and balance", r.status === 200 && r.json.view.reference === tracked.reference && r.json.view.statusLabel === "Received" && r.json.view.balanceCents === tracked.totalCents && r.json.view.lines.length === 1, r.json);
  check("tracking shows only the first name, no phone or email", r.json?.view?.firstName === "Track" && !JSON.stringify(r.json).includes("785") && !JSON.stringify(r.json).includes("example.com"), r.json?.view);
  r = await new Client().get(`/api/shop/northwind/track?ref=${tracked.reference}&t=${"x".repeat(32)}`);
  check("a wrong tracking token shows nothing", r.status === 404, r.status);
  r = await new Client().post("/api/shop/northwind/track", { reference: tracked.reference.toLowerCase(), phone: "0785193454" });
  check("reference + phone (typed differently) finds it", r.status === 200 && r.json.view.reference === tracked.reference && r.json.view.token === tracked.proofToken, r.json);
  const wrongPhone = await new Client().post("/api/shop/northwind/track", { reference: tracked.reference, phone: "0788000000" });
  const noSuch = await new Client().post("/api/shop/northwind/track", { reference: "WEB-NOPE1234", phone: "0785193454" });
  check("wrong phone and unknown reference give the same answer", wrongPhone.status === 404 && noSuch.status === 404 && wrongPhone.json.error === noSuch.json.error, [wrongPhone.json, noSuch.json]);
  r = await new Client().post("/api/shop/kigali-electronics/track", { reference: tracked.reference, phone: "0785193454" });
  check("another company's website can't see it", r.status === 404, r.status);
  const prober = new Client("10.77.77.77");
  let probe;
  for (let i = 0; i < 11; i++) probe = await prober.post("/api/shop/northwind/track", { reference: `WEB-GUESS${i}`, phone: "0785193454" });
  check("guessing is rate-limited", probe.status === 429, probe.status);
  const mail = (await outbox()).find((m) => m.subject?.includes(tracked.reference) && m.subject?.includes("we received"));
  check("guest's email has the order number and a tracking link", mail && mail.text?.includes(`/shop/northwind/track?ref=${tracked.reference}&t=${tracked.proofToken}`), mail);
  r = await new Client().get(`/shop/northwind/track?ref=${tracked.reference}&t=${tracked.proofToken}`);
  check("tracking page opens", r.status === 200 && r.text.includes("Your order or booking"), r.status);
  r = await new Client().get(`/api/shop/iteka-logistics/track?ref=${halfHire.reference}&t=x`);
  check("hire tracking needs its own token", r.status === 404, r.status);
  sale = (await dana.get("/api/sales")).json.sales.find((s) => s.reference === tracked.reference);
  r = await dana.post("/api/payments", { sourceType: "sale", sourceId: sale.id, amount: amt(Math.floor(tracked.totalCents / 2)) });
  const after = await new Client().get(`/api/shop/northwind/track?ref=${tracked.reference}&t=${tracked.proofToken}`);
  check("tracking shows a part payment", after.json?.view?.paidCents === Math.floor(tracked.totalCents / 2) && after.json.view.balanceCents > 0, after.json?.view);
  await new Promise((done) => setTimeout(done, 800));
  const payMail = (await outbox()).find((m) => /payment received/i.test(m.subject ?? "") && m.text?.includes(tracked.reference));
  check("payment email to a guest carries the tracking link", payMail && payMail.text?.includes(`/shop/northwind/track?ref=${tracked.reference}`), payMail?.text);

  console.log("\nGuest invoice on the tracking page");
  {
    const link = `?ref=${tracked.reference}&t=${tracked.proofToken}`;
    let v = (await new Client().get(`/api/shop/northwind/track${link}`)).json?.view;
    check("before delivery: no invoice and nothing to confirm", v && !v.invoiced && !v.canConfirm, v);
    r = await new Client().post("/api/shop/northwind/track/confirm", { ref: tracked.reference, t: tracked.proofToken });
    check("a guest can't confirm before the order is delivered and paid", r.status === 409, r.json);
    await dana.post("/api/payments", { sourceType: "sale", sourceId: sale.id, amount: amt(tracked.totalCents - Math.floor(tracked.totalCents / 2)) });
    v = (await new Client().get(`/api/shop/northwind/track${link}`)).json?.view;
    if (!v?.canConfirm) await dana.patch(`/api/sales/${sale.id}`, { status: "paid" });
    v = (await new Client().get(`/api/shop/northwind/track${link}`)).json?.view;
    check("delivered and paid: the guest is offered the invoice", v?.canConfirm === true && !v.invoiced, v);
    r = await new Client().post("/api/shop/northwind/track/confirm", { ref: tracked.reference, t: "x".repeat(32) });
    check("confirming needs the private tracking token", r.status === 404, r.status);
    r = await new Client().post("/api/shop/kigali-electronics/track/confirm", { ref: tracked.reference, t: tracked.proofToken });
    check("another company's site can't confirm it", r.status === 404, r.status);
    r = await new Client().post("/api/shop/northwind/track/confirm", { ref: tracked.reference, t: tracked.proofToken });
    check("guest confirms from the tracking link and gets the invoice", r.status === 201 && r.json.invoice?.number && r.json.invoice.confirmedBy === "customer", r.json);
    const number = r.json?.invoice?.number;
    r = await new Client().post("/api/shop/northwind/track/confirm", { ref: tracked.reference, t: tracked.proofToken });
    check("confirming twice returns the same invoice", r.status === 200 && r.json.invoice?.number === number, r.json);
    v = (await new Client().get(`/api/shop/northwind/track${link}`)).json?.view;
    check("tracking now shows the invoice", v?.invoiced === true && v.canConfirm === false, v);
    r = await new Client().get(`/shop/northwind/track/invoice${link}`);
    check("the guest invoice page opens with no account", r.status === 200 && r.text.includes(number) && r.text.includes("Back to tracking"), r.status);
    r = await new Client().get(`/shop/northwind/track/invoice?ref=${tracked.reference}&t=${"x".repeat(32)}`);
    check("the invoice page needs the right token", !r.text.includes(number) && !r.text.includes(">INVOICE<"), r.status);
    r = await new Client().get(`/shop/kigali-electronics/track/invoice${link}`);
    check("the invoice page won't open on another company's site", !r.text.includes(number) && !r.text.includes(">INVOICE<"), r.status);
    const invMail = (await outbox()).find((m) => m.subject?.includes(number ?? "???"));
    check("the guest's invoice email links to the invoice, not to an account", invMail && invMail.text?.includes(`/shop/northwind/track/invoice?ref=${tracked.reference}&t=${tracked.proofToken}`) && !invMail.text.includes("tab=invoices"), invMail?.text);
  }

  console.log("\nOffline app");
  const ref = `t${Date.now().toString(36)}abc`;
  const salesBefore = (await dana.get("/api/sales")).json.sales.length;
  r = await dana.post("/api/sales", { clientRef: ref, items: [{ productId: cable.id, quantity: 1 }] });
  const first = r.json?.sale;
  check("offline sale accepted with its device id", r.status === 201 && first?.clientRef === ref, r.json);
  r = await dana.post("/api/sales", { clientRef: ref, items: [{ productId: cable.id, quantity: 1 }] });
  check("the same offline sale sent again is saved once", r.status === 200 && r.json.duplicate && r.json.sale.id === first.id && (await dana.get("/api/sales")).json.sales.length === salesBefore + 1, r.json);
  r = await lena.post("/api/sales", { clientRef: ref, items: [{ productId: (await lena.get("/api/products")).json.products[0].id, quantity: 1 }] });
  check("another company can't collide with or read that id", r.status === 201 && r.json.sale.id !== first.id, r.json);
  const pref = `p${Date.now().toString(36)}xyz`;
  r = await dana.post("/api/products", { clientRef: pref, sku: `OFF-${Date.now() % 100000}`, name: "Offline product", price: "9.99", cost: "5", stockQty: 3, reorderLevel: 1, category: "General", unit: "pcs", status: "active" });
  const firstProduct = r.json?.product;
  r = await dana.post("/api/products", { clientRef: pref, sku: `OFF-X${Date.now() % 100000}`, name: "Offline product", price: "9.99" });
  check("the same offline product sent again is created once", firstProduct && r.status === 200 && r.json.product.id === firstProduct.id, r.json);
  r = await dana.post("/api/sales", { clientRef: "../bad ref", items: [{ productId: cable.id, quantity: 1 }] });
  check("a malformed device id is ignored, not stored", r.status === 201 && r.json.sale.clientRef === null, r.json?.sale?.clientRef);
  const manifest = await new Client().get("/manifest.webmanifest");
  check("install manifest is served", manifest.status === 200 && manifest.json?.display === "standalone" && manifest.json.icons.length >= 3, manifest.status);
  const sw = await new Client().get("/sw.js");
  check("offline worker is served", sw.status === 200 && sw.text.includes("itk-pages"), sw.status);
  for (const page of ["/terms", "/privacy", "/why"]) {
    const res = await new Client().get(page);
    check(`${page} page opens`, res.status === 200, res.status);
  }
  check("privacy page names Rwanda's data protection law", (await new Client().get("/privacy")).text.includes("058/2021"), null);
  check("sign-up links the Terms and Privacy", (await new Client().get("/register")).text.includes("/privacy"), null);

  console.log("\nDownloads");
  {
    const all = (await dana.get("/api/sales")).json.sales;
    const wrong = all.filter((x) => x.status === "paid" && x.paidCents !== x.totalCents && !x.clientRef);
    check("every sale marked paid is paid in full (no false balance due)", wrong.length === 0, wrong.slice(0, 3).map((x) => [x.reference, x.paidCents, x.totalCents]));
  }
  r = await moses.get("/api/export?type=bookings&format=pdf");
  check("hire bookings download as PDF", r.status === 200 && r.text.startsWith("%PDF-"), r.status);
  r = await moses.get("/api/export?type=bookings&format=csv");
  check("hire bookings CSV has paid and balance", r.status === 200 && r.text.includes("Balance due") && r.text.includes(halfHire.reference), r.status);

  console.log("\nPayment checks page");
  r = await dana.get("/dashboard/payment-checks");
  check("staff page opens", r.status === 200 && r.text.includes("Payment checks"), r.status);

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
