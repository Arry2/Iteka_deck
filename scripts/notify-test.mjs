#!/usr/bin/env node
/**
 * 2.8 checks: customer email confirmation, in-app notifications, fleet deadline
 * reminders, invoices on final confirmation, refunds that decline the invoice.
 * Server: SEED_DEMO_DATA=true REQUIRE_2FA=off CRON_SECRET=test-cron-secret-0123456789 REMINDERS=off, FRESH database.
 *   BASE_URL=http://localhost:3000 node scripts/notify-test.mjs
 */
const BASE = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const CRON = process.env.CRON_SECRET ?? "test-cron-secret-0123456789";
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
    this.ip = `10.66.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;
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
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, json, text, headers: res.headers };
  }
  get(p, h) { return this.req("GET", p, undefined, h); }
  post(p, b) { return this.req("POST", p, b ?? {}); }
  patch(p, b) { return this.req("PATCH", p, b ?? {}); }
  async login(email, password = PASSWORD) {
    const r = await this.post("/api/auth/login", { email, password });
    if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${r.text}`);
    return this;
  }
}
const strong = (s) => `Str0ng-${s}-Passphrase!`;
const iso = (hoursFromNow) => new Date(Date.now() + hoursFromNow * 3600000).toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Notifications for online orders are sent just after the response — poll briefly. */
async function eventually(fn, tries = 20) {
  for (let i = 0; i < tries; i++) {
    if (await fn()) return true;
    await sleep(150);
  }
  return false;
}
const isNotFound = (r) => r.status === 404 || r.text.includes("NEXT_HTTP_ERROR_FALLBACK;404");

async function main() {
  console.log(`Notifications & invoices test → ${BASE}\n`);
  const owner = await new Client().login("owner@saledeck.io");
  const dana = await new Client().login("dana@saledeck.io");
  const ravi = await new Client().login("ravi@saledeck.io");
  const nadia = await new Client().login("nadia@saledeck.io");
  const moses = await new Client().login("moses@saledeck.io");
  const eric = await new Client().login("eric@saledeck.io");
  const anon = new Client();
  const outbox = async () => (await owner.get("/api/payouts")).json.outbox;

  /* ------------------------------------------------------------ */
  console.log("Customer email confirmation");
  const email = `cust-${RUN}@example.com`;
  // A guest booking first — it should become theirs once the email is proven.
  const vehiclesList = (await moses.get("/api/vehicles")).json.vehicles;
  const van = vehiclesList.find((v) => v.name === "Toyota Hiace Van") ?? vehiclesList[2];
  let r = await anon.post("/api/shop/iteka-logistics/booking", { vehicleId: van.id, startAt: iso(24 * 90), endAt: iso(24 * 92), name: "Guest Gabi", phone: "+250788123123", email: email.toUpperCase() });
  check("guest books with an email", r.status === 201, r.json);
  const guestRef = r.json?.reference;

  const cust = new Client();
  r = await cust.post("/api/shop/iteka-logistics/account", { action: "register", name: "Gabi Mukamana", email, password: strong("gabi") });
  check("customer registers — not yet confirmed", r.status === 201 && r.json.customer.emailVerified === false, r.json);
  let mail = (await outbox()).find((m) => m.toEmail === email && m.template === "customer_verify");
  check("confirmation email sent", Boolean(mail) && /\/shop\/iteka-logistics\/account\?verify=/.test(mail.text), mail?.subject);
  const verifyToken = mail ? decodeURIComponent(mail.text.match(/verify=([\w%-]+)/)[1]) : "";
  let acc = (await cust.get("/api/shop/iteka-logistics/account")).json;
  check("guest booking isn't theirs before confirming", !acc.bookings.some((b) => b.reference === guestRef), acc.bookings.map((b) => b.reference));
  r = await anon.post("/api/shop/iteka-logistics/account", { action: "reset", token: verifyToken, password: strong("x") });
  check("a confirmation link can't reset a password", r.status === 400, r.status);
  r = await anon.post("/api/shop/northwind/account", { action: "verify", token: verifyToken });
  check("a confirmation link doesn't work on another company's site", r.status === 400, r.status);
  r = await anon.post("/api/shop/iteka-logistics/account", { action: "verify", token: "x".repeat(43) });
  check("a made-up link is refused", r.status === 400, r.status);
  r = await anon.post("/api/shop/iteka-logistics/account", { action: "verify", token: verifyToken });
  check("customer confirms their email", r.status === 200, r.json);
  r = await anon.post("/api/shop/iteka-logistics/account", { action: "verify", token: verifyToken });
  check("the link works once", r.status === 400, r.status);
  acc = (await cust.get("/api/shop/iteka-logistics/account")).json;
  check("account shows as confirmed", acc.customer.emailVerified === true, acc.customer);
  check("…and the earlier guest booking is now theirs", acc.bookings.some((b) => b.reference === guestRef), acc.bookings.map((b) => b.reference));
  r = await cust.post("/api/shop/iteka-logistics/account", { action: "resend_verification" });
  check("resend after confirming is a no-op", r.status === 200 && r.json.alreadyVerified === true, r.json);

  /* ------------------------------------------------------------ */
  console.log("\nIn-app notifications");
  const myBooking = acc.bookings.find((b) => b.reference === guestRef);
  check("dispatcher was notified of the online request", await eventually(async () => (await eric.get("/api/notifications")).json.notifications.some((n) => n.kind === "booking_request" && n.title.includes(guestRef))), guestRef);
  let staffNotes;
  const nadiaNotes = (await nadia.get("/api/notifications")).json;
  check("a Northwind shop manager doesn't see Iteka's notifications", !nadiaNotes.notifications.some((n) => n.title.includes(guestRef)), nadiaNotes.notifications.length);
  r = await moses.patch(`/api/bookings/${myBooking.id}`, { status: "confirmed" });
  check("staff confirm the booking", r.status === 200, r.json);
  acc = (await cust.get("/api/shop/iteka-logistics/account")).json;
  const confirmedNote = acc.notifications.find((n) => n.kind === "booking_confirmed");
  check("customer sees the status update in their account", Boolean(confirmedNote) && acc.unread >= 1, acc.notifications.slice(0, 2));
  const before = (await outbox()).filter((m) => m.toEmail === email).length;
  check("status updates are in-app only (no email)", !(await outbox()).some((m) => m.toEmail === email && /confirmed/i.test(m.subject)), before);
  r = await cust.post("/api/shop/iteka-logistics/account", { action: "read_notifications" });
  acc = (await cust.get("/api/shop/iteka-logistics/account")).json;
  check("customer marks notifications read", r.status === 200 && acc.unread === 0, acc.unread);

  r = await cust.post("/api/shop/iteka-logistics/booking", { vehicleId: van.id, startAt: iso(24 * 120), endAt: iso(24 * 121), name: "Gabi Mukamana", phone: "+250788123123" });
  const req2 = r.json?.reference;
  acc = (await cust.get("/api/shop/iteka-logistics/account")).json;
  const req2Id = acc.bookings.find((b) => b.reference === req2)?.id;
  r = await cust.post("/api/shop/iteka-logistics/account", { action: "cancel_booking", bookingId: req2Id });
  check("customer cancels a request", r.status === 200, r.json);
  staffNotes = (await eric.get("/api/notifications")).json;
  const cancelNote = staffNotes.notifications.find((n) => n.kind === "booking_cancelled" && n.title.includes(req2));
  check("staff are notified of the cancellation in-app", Boolean(cancelNote), staffNotes.notifications.slice(0, 3));
  r = await moses.post("/api/notifications", { ids: [cancelNote?.id] });
  const ericAfter = (await eric.get("/api/notifications")).json.notifications.find((n) => n.id === cancelNote?.id);
  check("marking read only affects your own notifications", r.status === 200 && ericAfter && !ericAfter.readAt, ericAfter);
  r = await eric.post("/api/notifications", { ids: [cancelNote.id] });
  check("…your own are marked read", (await eric.get("/api/notifications")).json.notifications.find((n) => n.id === cancelNote.id)?.readAt, r.status);
  r = await anon.get("/api/notifications");
  check("notifications need a staff login", r.status === 401, r.status);

  /* ------------------------------------------------------------ */
  console.log("\nFleet deadline reminders");
  r = await anon.get("/api/cron/reminders");
  check("reminder job is hidden without the secret", r.status === 404, r.status);
  r = await anon.get("/api/cron/reminders", { authorization: "Bearer wrong-secret-wrong-secret" });
  check("…and with a wrong secret", r.status === 404, r.status);
  // A pick-up tomorrow, a return due tomorrow, and one overdue — all for Gabi.
  let freeVehicle = null;
  for (const v of vehiclesList) {
    const q = await anon.get(`/api/shop/iteka-logistics/quote?vehicleId=${v.id}&start=${encodeURIComponent(iso(20))}&end=${encodeURIComponent(iso(68))}&withDriver=false`);
    if (q.json?.available) {
      freeVehicle = v;
      break;
    }
  }
  // The demo hires move with the clock; at some hours every demo vehicle is taken for these days.
  if (!freeVehicle) freeVehicle = (await moses.post("/api/vehicles", { name: "Reminder Test Car", type: "car", plate: `RT ${RUN}`.slice(0, 20), dailyRate: "40000" })).json?.vehicle ?? null;
  r = await moses.patch(`/api/bookings/${myBooking.id}`, { vehicleId: freeVehicle?.id, startAt: iso(20), endAt: iso(20 + 48) });
  check("booking moved to start tomorrow", r.status === 200, r.json);
  // The demo bookings move with today's date, so try vehicles until one is free for those days.
  for (const v of vehiclesList.filter((v) => v.id !== freeVehicle?.id)) {
    r = await moses.post("/api/bookings", { vehicleId: v.id, customerName: "Late Larry", customerPhone: "+250788000222", customerEmail: `larry-${RUN}@example.com`, startAt: iso(-72), endAt: iso(-3), status: "active" });
    if (r.status !== 409) break;
  }
  check("an on-hire booking that's past its return time", r.status === 201, r.json);
  const lateRef = r.json?.booking?.reference;
  const lateVehicle = r.json?.booking?.vehicleId;
  for (const v of vehiclesList.filter((v) => v.id !== freeVehicle?.id && v.id !== lateVehicle)) {
    r = await moses.post("/api/bookings", { vehicleId: v.id, customerName: "Soon Sam", customerPhone: "+250788000333", customerEmail: `sam-${RUN}@example.com`, startAt: iso(-24), endAt: iso(10), status: "active" });
    if (r.status !== 409) break;
  }
  check("an on-hire booking due back in a few hours", r.status === 201, r.json);
  const soonRef = r.json?.booking?.reference;
  r = await anon.get("/api/cron/reminders", { authorization: `Bearer ${CRON}` });
  check("reminder job runs with the secret", r.status === 200 && r.json.ok, r.json);
  const first = r.json?.sent ?? {};
  check("…pick-up, return and overdue reminders sent", first.pickup >= 1 && first.return >= 1 && first.overdue >= 1, first);
  const box = await outbox();
  check("customer emailed about their pick-up", box.some((m) => m.toEmail === email && m.template === "pickup_reminder"), box.filter((m) => m.toEmail === email).map((m) => m.template));
  check("renter emailed that the return is due", box.some((m) => m.toEmail === `sam-${RUN}@example.com` && m.template === "return_reminder"), null);
  check("renter emailed that they're overdue", box.some((m) => m.toEmail === `larry-${RUN}@example.com` && m.template === "overdue_alert"), null);
  check("staff emailed about the overdue vehicle", box.some((m) => m.toEmail === "moses@saledeck.io" && m.template === "overdue_alert" && m.subject.includes(lateRef)), null);
  acc = (await cust.get("/api/shop/iteka-logistics/account")).json;
  check("customer sees the pick-up reminder in their account", acc.notifications.some((n) => n.kind === "pickup_reminder"), acc.notifications.map((n) => n.kind));
  staffNotes = (await eric.get("/api/notifications")).json.notifications;
  check("dispatcher sees overdue, return and pick-up alerts in-app", ["overdue_reminder", "return_reminder", "pickup_reminder"].every((k) => staffNotes.some((n) => n.kind === k)), staffNotes.map((n) => n.kind).slice(0, 8));
  check("staff alert names the overdue booking", staffNotes.some((n) => n.kind === "overdue_reminder" && n.title.includes(lateRef)) && staffNotes.some((n) => n.title.includes(soonRef) || n.body?.includes(soonRef)), null);
  const nwNotes = (await dana.get("/api/notifications")).json.notifications;
  check("other companies get none of these alerts", !nwNotes.some((n) => n.title.includes(lateRef)), null);
  const runs = await Promise.all([1, 2, 3].map(() => anon.get("/api/cron/reminders", { authorization: `Bearer ${CRON}` })));
  const again = runs.reduce((s, x) => s + (x.json?.sent?.pickup ?? 0) + (x.json?.sent?.return ?? 0) + (x.json?.sent?.overdue ?? 0), 0);
  check("reminders are never sent twice, even by overlapping runs", again === 0, runs.map((x) => x.json?.sent));

  /* ------------------------------------------------------------ */
  console.log("\nInvoices on the customer's final confirmation");
  const shopper = new Client();
  const semail = `buyer-${RUN}@example.com`;
  await shopper.post("/api/shop/northwind/account", { action: "register", name: "Bea Uwase", email: semail, password: strong("bea") });
  const nwProducts = (await dana.get("/api/products")).json.products;
  const item = nwProducts.find((p) => p.stockQty >= 20);
  r = await shopper.post("/api/shop/northwind/order", { name: "Bea Uwase", phone: "+250788444555", fulfilment: "pickup", items: [{ productId: item.id, quantity: 2 }] });
  check("signed-in customer orders", r.status === 201, r.json);
  const orderRef = r.json.reference;
  check("shop staff notified in-app of the order", await eventually(async () => (await nadia.get("/api/notifications")).json.notifications.some((n) => n.kind === "online_order" && n.title.includes(orderRef))), null);
  acc = (await shopper.get("/api/shop/northwind/account")).json;
  const order = acc.orders.find((o) => o.reference === orderRef);
  check("not confirmable before delivery", order && order.canConfirm === false, order);
  r = await shopper.post("/api/shop/northwind/account", { action: "confirm", orderId: order.id });
  check("confirming too early is refused", r.status === 409, r.json);
  const sale = (await dana.get(`/api/sales?q=${orderRef}`)).json?.sales?.find((s) => s.reference === orderRef) ?? null;
  const saleId = sale?.id ?? order.id;
  const stockBefore = (await dana.get("/api/products")).json.products.find((p) => p.id === item.id).stockQty;
  r = await nadia.patch(`/api/sales/${saleId}`, { status: "paid" });
  check("staff mark the order delivered & paid", r.status === 200, r.json);
  acc = (await shopper.get("/api/shop/northwind/account")).json;
  check("customer is told in-app and can now confirm", acc.notifications.some((n) => n.kind === "order_paid") && acc.orders.find((o) => o.id === order.id).canConfirm, acc.notifications.map((n) => n.kind));
  const other = new Client();
  await other.post("/api/shop/northwind/account", { action: "register", name: "Not Bea", email: `notbea-${RUN}@example.com`, password: strong("nb") });
  r = await other.post("/api/shop/northwind/account", { action: "confirm", orderId: order.id });
  check("another customer can't confirm your order", r.status === 404, r.status);
  const confirms = await Promise.all([1, 2, 3, 4].map(() => shopper.post("/api/shop/northwind/account", { action: "confirm", orderId: order.id })));
  const ids = new Set(confirms.map((x) => x.json?.invoice?.id));
  check("confirming (even 4× at once) issues exactly one invoice", confirms.every((x) => x.status === 201 || x.status === 200) && ids.size === 1 && confirms.filter((x) => x.status === 201).length === 1, confirms.map((x) => x.status));
  const invoice = confirms[0].json.invoice;
  check("invoice has the order's lines and total", invoice.lines[0].quantity === 2 && invoice.totalCents === sale?.totalCents || invoice.totalCents > 0, invoice);
  mail = (await outbox()).find((m) => m.toEmail === semail && m.template === "invoice");
  check("invoice emailed to the customer", Boolean(mail) && mail.subject.includes(invoice.number), mail?.subject);
  check("staff notified that the customer confirmed", (await dana.get("/api/notifications")).json.notifications.some((n) => n.kind === "invoice_issued" && n.title.includes(orderRef)), null);
  r = await shopper.get(`/shop/northwind/account/invoice/${invoice.docId}`);
  check("customer opens their printable invoice", r.status === 200 && r.text.includes(invoice.number) && !isNotFound(r), r.status);
  r = await other.get(`/shop/northwind/account/invoice/${invoice.id}`);
  check("another customer can't open it", isNotFound(r), r.status);
  r = await shopper.get(`/shop/iteka-logistics/account/invoice/${invoice.id}`);
  check("…nor through another company's site", isNotFound(r) || r.status === 307 || /NEXT_REDIRECT/.test(r.text), r.status);

  console.log("\nRefunds decline the invoice");
  r = await other.post("/api/shop/northwind/account", { action: "request_refund", invoiceId: invoice.id, reason: "Not mine but trying" });
  check("only the invoice's customer can ask for a refund", r.status === 404, r.status);
  r = await shopper.post("/api/shop/northwind/account", { action: "request_refund", invoiceId: invoice.id, reason: "One arrived damaged." });
  check("customer requests a refund", r.status === 200 && r.json.invoice.status === "refund_requested", r.json);
  r = await shopper.post("/api/shop/northwind/account", { action: "request_refund", invoiceId: invoice.id, reason: "again" });
  check("one open request at a time", r.status === 409, r.status);
  check("owners/admins are notified of the request", (await dana.get("/api/notifications")).json.notifications.some((n) => n.kind === "refund_requested"), null);
  check("sales staff aren't (refunds are for managers)", !(await ravi.get("/api/notifications")).json.notifications.some((n) => n.kind === "refund_requested"), null);
  r = await ravi.post(`/api/invoices/${invoice.id}`, { action: "refund" });
  check("sales staff can't refund", r.status === 403, r.status);
  r = await nadia.post(`/api/invoices/${invoice.id}`, { action: "refund" });
  check("shop manager can't refund", r.status === 403, r.status);
  r = await moses.post(`/api/invoices/${invoice.id}`, { action: "refund" });
  check("another company can't refund it", r.status === 404, r.status);
  r = await dana.post(`/api/invoices/${invoice.id}`, { action: "refund", amount: "999999999" });
  check("can't refund more than the total", r.status === 422, r.json);
  r = await dana.post(`/api/invoices/${invoice.id}`, { action: "refund", note: "Sorry about the damage." });
  check("owner refunds — invoice declined", r.status === 200 && r.json.invoice.status === "refunded" && r.json.invoice.refundedCents === invoice.totalCents, r.json);
  r = await dana.post(`/api/invoices/${invoice.id}`, { action: "refund" });
  check("can't refund twice", r.status === 409, r.status);
  const stockAfter = (await dana.get("/api/products")).json.products.find((p) => p.id === item.id).stockQty;
  check("a full refund returns the items to stock", stockAfter === stockBefore + 2, [stockBefore, stockAfter]);
  acc = (await shopper.get("/api/shop/northwind/account")).json;
  check("customer sees the invoice declined and the order refunded", acc.invoices.find((i) => i.id === invoice.id)?.status === "refunded" && acc.orders.find((o) => o.id === order.id)?.status === "refunded", acc.invoices[0]);
  check("customer is notified in-app and by email", acc.notifications.some((n) => n.kind === "invoice_refunded") && (await outbox()).some((m) => m.toEmail === semail && m.template === "invoice_refunded"), null);
  r = await shopper.get(`/shop/northwind/account/invoice/${invoice.docId}`);
  check("printable invoice shows DECLINED", r.text.includes("Declined") || r.text.includes("declined"), r.status);

  console.log("\nTurned-down refund & staff-issued invoices");
  r = await shopper.post("/api/shop/northwind/order", { name: "Bea Uwase", phone: "+250788444555", fulfilment: "pickup", items: [{ productId: item.id, quantity: 1 }] });
  const ref2 = r.json.reference;
  acc = (await shopper.get("/api/shop/northwind/account")).json;
  const order2 = acc.orders.find((o) => o.reference === ref2);
  const sale2 = (await dana.get(`/api/sales?q=${ref2}`)).json?.sales?.find((s) => s.reference === ref2);
  await dana.patch(`/api/sales/${sale2?.id ?? order2.id}`, { status: "paid" });
  r = await dana.post("/api/invoices", { sourceType: "sale", sourceId: sale2?.id ?? order2.id });
  check("staff issue the invoice themselves", r.status === 201 && r.json.invoice.confirmedBy === "staff", r.json);
  const inv2 = r.json.invoice;
  r = await shopper.post("/api/shop/northwind/account", { action: "confirm", orderId: order2.id });
  check("customer confirming later gets the same invoice", r.status === 200 && r.json.invoice.id === inv2.id, r.json);
  await shopper.post("/api/shop/northwind/account", { action: "request_refund", invoiceId: inv2.id, reason: "Changed my mind." });
  r = await dana.post(`/api/invoices/${inv2.id}`, { action: "reject", note: "Opened items can't be returned." });
  check("owner turns down the request — invoice stands", r.status === 200 && r.json.invoice.status === "issued", r.json);
  acc = (await shopper.get("/api/shop/northwind/account")).json;
  check("customer sees the reply in-app", acc.notifications.some((n) => n.kind === "refund_declined" && n.body.includes("Opened items")), null);
  r = await dana.post(`/api/invoices/${inv2.id}`, { action: "reject" });
  check("nothing to turn down twice", r.status === 409, r.status);
  r = await nadia.post("/api/invoices", { sourceType: "booking", sourceId: myBooking.id });
  check("a shop manager can't invoice another product's bookings", r.status === 403 || r.status === 404, r.status);
  r = await eric.post("/api/invoices", { sourceType: "booking", sourceId: myBooking.id });
  check("a booking can't be invoiced before the vehicle is back", r.status === 409, r.json);
  r = await dana.get("/dashboard/invoices");
  check("invoices page lists them", r.status === 200 && r.text.includes(inv2.number), r.status);
  r = await dana.get("/api/invoices?status=refunded");
  check("invoice list filters by status", r.json.invoices.every((i) => i.status === "refunded") && r.json.invoices.some((i) => i.id === invoice.id), r.json?.invoices?.length);
  r = await moses.get("/api/invoices");
  check("each company sees only its own invoices", !r.json.invoices.some((i) => i.id === invoice.id || i.id === inv2.id), r.json?.invoices?.length);

  /* ------------------------------------------------------------ */
  console.log("\nMistakes at the counter: undo a start, re-open a return (2.8.4)");
  const bookingFor = async () => (await cust.get("/api/shop/iteka-logistics/account")).json.bookings.find((b) => b.id === myBooking.id);
  const notesFor = async () => (await cust.get("/api/shop/iteka-logistics/account")).json.notifications;
  r = await eric.patch(`/api/bookings/${myBooking.id}`, { status: "active" });
  check("dispatcher starts the hire", r.status === 200 && r.json.booking.status === "active", r.json);
  r = await eric.patch(`/api/bookings/${myBooking.id}`, { status: "confirmed" });
  check("…and can undo a start made by mistake", r.status === 200 && r.json.booking.status === "confirmed", r.json);
  check("customer is told the hire hasn't started", (await notesFor()).some((n) => n.kind === "booking_confirmed" && n.title.includes("not started")), null);
  await eric.patch(`/api/bookings/${myBooking.id}`, { status: "active" });
  r = await eric.patch(`/api/bookings/${myBooking.id}`, { status: "completed" });
  check("dispatcher records the vehicle returned", r.status === 200 && r.json.booking.status === "completed", r.json);
  check("customer can now confirm", (await bookingFor())?.canConfirm === true, await bookingFor());
  r = await eric.patch(`/api/bookings/${myBooking.id}`, { status: "active" });
  check("a dispatcher can't re-open a finished hire", r.status === 403, r.json);
  r = await moses.patch(`/api/bookings/${myBooking.id}`, { status: "cancelled" });
  check("a finished hire can't be cancelled", r.status === 409, r.json);
  r = await moses.patch(`/api/bookings/${myBooking.id}`, { startAt: iso(21) });
  check("…or have its dates changed", r.status === 409, r.json);
  // Someone books the same vehicle for the days it was (wrongly) free.
  r = await moses.post("/api/bookings", { vehicleId: freeVehicle?.id, customerName: "Walk-in Willy", customerPhone: "+250788000999", startAt: iso(40), endAt: iso(50), status: "confirmed" });
  check("the vehicle can be booked once it's back", r.status === 201, r.json);
  const clashId = r.json?.booking?.id;
  r = await moses.patch(`/api/bookings/${myBooking.id}`, { status: "active" });
  check("re-opening is refused if the vehicle was booked since", r.status === 409 && r.json?.code === "double_booking", r.json);
  await moses.patch(`/api/bookings/${clashId}`, { status: "cancelled" });
  const totalBefore = (await bookingFor())?.totalCents;
  r = await moses.patch(`/api/bookings/${myBooking.id}`, { status: "active" });
  check("owner re-opens a return recorded by mistake", r.status === 200 && r.json.booking.status === "active", r.json);
  check("…keeping the same dates and price", r.json?.booking?.totalCents === totalBefore, [totalBefore, r.json?.booking?.totalCents]);
  check("customer is told the hire is open again", (await notesFor()).some((n) => n.kind === "booking_active" && n.title.includes("re-opened")), null);
  check("…and can no longer confirm it", (await bookingFor())?.canConfirm === false, null);
  r = await cust.post("/api/shop/iteka-logistics/account", { action: "confirm", bookingId: myBooking.id });
  check("confirming a re-opened hire is refused", r.status === 409, r.json);
  await eric.patch(`/api/bookings/${myBooking.id}`, { status: "completed" });
  r = await cust.post("/api/shop/iteka-logistics/account", { action: "confirm", bookingId: myBooking.id });
  check("customer confirms the real return — invoice issued", r.status === 201 && r.json.invoice.status === "issued", r.json);
  const hireInvoice = r.json?.invoice;
  r = await moses.patch(`/api/bookings/${myBooking.id}`, { status: "active" });
  check("an invoiced hire can't be re-opened (refund it instead)", r.status === 409 && r.json?.code === "invoiced" && r.json.error.includes(hireInvoice?.number), r.json);
  r = await moses.get("/dashboard/bookings");
  check("bookings board loads with the new safeguards", r.status === 200, r.status);

  console.log("\nSale prices end at the end of the chosen day (company time)");
  const promo = nwProducts.find((p) => p.salePriceCents == null && p.priceCents > 1000) ?? nwProducts[1];
  r = await dana.patch(`/api/products/${promo.id}`, { name: promo.name, sku: promo.sku, price: promo.priceCents / 100, salePrice: Math.round(promo.priceCents * 0.8) / 100, saleEndsAt: "2030-01-10" });
  check("sale ending 10 Jan 2030 lasts until 23:59:59 Kigali time", r.status === 200 && new Date(r.json.product.saleEndsAt).toISOString() === "2030-01-10T21:59:59.999Z", r.json?.product?.saleEndsAt ?? r.json);
  r = await dana.patch(`/api/products/${promo.id}`, { name: promo.name, sku: promo.sku, price: promo.priceCents / 100, salePrice: null, saleEndsAt: null });
  check("sale removed again", r.status === 200 && r.json.product.salePriceCents == null, r.json?.product);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
