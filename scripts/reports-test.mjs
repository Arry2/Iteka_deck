#!/usr/bin/env node
/**
 * 2.20 checks: day closing (X/Z reports), locked closed days, month/quarter/year
 * reports, the sales search with status filters, and paying plans by MoMo USSD
 * with the owner's approve / reject / refund. Run against a server started with
 * SEED_DEMO_DATA=true REQUIRE_2FA=off on a FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/reports-test.mjs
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

const isNotFound = (r) => r.status === 404 || r.text.includes("NEXT_HTTP_ERROR_FALLBACK;404");

async function main() {
  console.log(`Reports & MoMo USSD test (2.20) → ${BASE}\n`);
  const owner = await new Client().login("owner@saledeck.io");
  const dana = await new Client().login("dana@saledeck.io");
  const ravi = await new Client().login("ravi@saledeck.io");
  const lena = await new Client().login("lena@saledeck.io");
  const anon = new Client();
  let r;

  const products = (await dana.get("/api/products")).json.products.filter((p) => p.status === "active" && p.stockQty >= 20);
  const item = products[0];
  const customer = (await dana.get("/api/customers")).json.customers[0];
  const sell = (extra = {}) => dana.post("/api/sales", { customerId: customer.id, status: "paid", paymentMethod: "cash", items: [{ productId: item.id, quantity: 1 }], ...extra });

  console.log("X report and closing the first day");
  r = await anon.get("/api/reports/day");
  check("X report needs a login", r.status === 401, r.status);
  r = await dana.get("/api/reports/day");
  check("X report loads with the next number Z-0001", r.status === 200 && r.json.nextNumber === "Z-0001" && r.json.lastClosing === null, r.json);
  const startCash = r.json.totals.received.cash;
  const s1 = (await sell()).json.sale;
  const s2 = (await sell({ paymentMethod: "mobile_money" })).json.sale;
  const s3 = (await sell({ status: "pending" })).json.sale;
  r = await dana.get("/api/reports/day");
  const x = r.json.totals;
  check("cash sale shows in cash received", x.received.cash - startCash === s1.totalCents, { cash: x.received.cash, startCash, total: s1.totalCents });
  check("MoMo sale shows in mobile money", x.received.mobile_money >= s2.totalCents, x.received);
  check("unpaid sale counts as credit, not money received", x.creditCents >= s3.totalCents, x.creditCents);
  check("expected cash = cash received (no float)", r.json.cashExpectedCents === x.received.cash - x.refundedMoney.cash, r.json.cashExpectedCents);

  r = await dana.post("/api/reports/day", {});
  check("closing needs the counted cash", r.status === 422, r.status);
  r = await dana.post("/api/reports/day", { cashCounted: "-5" });
  check("negative counted cash refused", r.status === 422, r.status);
  r = await dana.post("/api/reports/day", { cashCounted: "abc" });
  check("counted cash must be a number", r.status === 422, r.status);
  const expected = x.received.cash - x.refundedMoney.cash;
  const counted = (expected / 100 + 1000 - 10).toFixed(2); // float 1,000, short by 10
  r = await dana.post("/api/reports/day", { openingFloat: "1000", cashCounted: counted, note: "Short test" });
  check("day closed as Z-0001", r.status === 201 && r.json.closing.number === "Z-0001", r.json);
  check("difference = counted − (float + cash) = short 10", r.json?.closing?.differenceCents === -1000, r.json?.closing);
  const z1 = r.json.closing;
  r = await dana.post("/api/reports/day", { cashCounted: "0" });
  check("closing again within the same second is refused", r.status === 409, r.status);
  const closings = (await dana.get("/api/reports/closings")).json.closings;
  check("Z reports list has the new report", closings.some((c) => c.label === "Z-0001" && c.differenceCents === -1000), closings.slice(0, 2));
  r = await lena.get("/api/reports/closings");
  check("another company doesn't see these Z reports", r.status === 200 && !r.json.closings.some((c) => c.id === z1.id), r.json);

  console.log("\nA closed day is locked");
  r = await dana.patch(`/api/sales/${s1.id}`, { items: [{ productId: item.id, quantity: 3 }] });
  check("can't change the items of a sale in a closed day", r.status === 409 && r.json.code === "day_closed", r.json);
  r = await dana.patch(`/api/sales/${s1.id}`, { customerId: null });
  check("can't change its customer", r.status === 409, r.status);
  r = await dana.del(`/api/sales/${s1.id}`);
  check("can't delete it", r.status === 409 && /Refund it/.test(r.json.error), r.json);
  r = await dana.patch(`/api/sales/${s1.id}`, { notes: "Customer called" });
  check("a note can still be added", r.status === 200, r.status);
  r = await dana.patch(`/api/sales/${s3.id}`, { status: "paid" });
  check("an old unpaid sale can still be marked paid", r.status === 200 && r.json.sale.status === "paid", r.json);
  r = await dana.patch(`/api/sales/${s1.id}`, { status: "refunded" });
  check("an old sale can still be refunded", r.status === 200 && r.json.sale.status === "refunded", r.json);

  r = await dana.get("/api/reports/day");
  const x2 = r.json.totals;
  check("the refund counts today (next Z), not in Z-0001", x2.refundsCount >= 1 && x2.refundsCents >= s1.totalCents, x2);
  check("the late payment counts as money received today", x2.receivedTotalCents >= s3.totalCents, x2);
  check("old sales aren't counted again in today's sales", x2.salesCount === 0, x2.salesCount);
  await new Promise((res) => setTimeout(res, 1100));
  r = await dana.post("/api/reports/day", { cashCounted: ((x2.received.cash - x2.refundedMoney.cash) / 100).toFixed(2) });
  check("second day closed as Z-0002, cash correct", r.status === 201 && r.json.closing.number === "Z-0002" && r.json.closing.differenceCents === 0, r.json);
  r = await dana.patch(`/api/sales/${s1.id}`, { status: "paid" });
  check("a refund from a closed day can't be undone", r.status === 409, r.status);

  console.log("\nPrinting");
  r = await dana.get(`/reports/z/${z1.id}`);
  check("Z report prints", r.status === 200 && r.text.includes("Z REPORT") && r.text.includes("Z-0001") && r.text.includes("SHORT"), r.status);
  r = await dana.get(`/reports/z/${z1.id}?w=58`);
  check("Z report at 58 mm", r.status === 200 && r.text.includes("58mm"), r.status);
  r = await dana.get(`/reports/z/${z1.id}?size=a4`);
  check("Z report on A4", r.status === 200 && r.text.includes("size: A4"), r.status);
  r = await lena.get(`/reports/z/${z1.id}`);
  check("another company can't open this Z report", isNotFound(r), r.status);
  r = await dana.get("/reports/x");
  check("X report prints", r.status === 200 && r.text.includes("X REPORT"), r.status);

  console.log("\nMonth, quarter and year reports");
  const now = new Date();
  r = await dana.get(`/api/reports/summary?period=month&year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
  const rep = r.json?.report;
  check("month report loads", r.status === 200 && rep.kind === "month" && rep.rows.length >= 1, r.status);
  check("month report lists Z-0001 with its shortage", rep.closings.some((c) => c.number === "Z-0001") && rep.cashShortCents <= -1000, { closings: rep?.closings, short: rep?.cashShortCents });
  check("month totals = sum of the days", rep.rows.reduce((s, x) => s + x.netSalesCents, 0) === rep.totals.netSalesCents, null);
  r = await dana.get(`/api/reports/summary?period=quarter&year=${now.getFullYear()}&quarter=${Math.ceil((now.getMonth() + 1) / 3)}`);
  check("quarter report has 3 months (or fewer this quarter)", r.status === 200 && r.json.report.rows.length >= 1 && r.json.report.rows.length <= 3, r.json?.report?.rows?.length);
  r = await dana.get(`/api/reports/summary?period=year&year=${now.getFullYear()}`);
  check("year report has a row per month so far", r.status === 200 && r.json.report.rows.length === now.getMonth() + 1, r.json?.report?.rows?.length);
  r = await dana.get(`/api/reports/summary?period=month&year=${now.getFullYear()}&month=13`);
  check("a wrong month is refused", r.status === 422, r.status);
  r = await dana.get(`/api/reports/summary?period=year&year=${now.getFullYear()}&format=csv`);
  check("year report downloads for Excel", r.status === 200 && /text\/csv/.test(r.headers.get("content-type") ?? "") && r.text.includes("Net sales"), r.status);
  r = await ravi.get(`/api/reports/summary?period=month`);
  check("staff can't see the money reports", r.status === 403, r.status);
  r = await dana.get(`/reports/period?period=month&year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
  check("period report prints", r.status === 200 && r.text.includes("Sales report"), r.status);

  console.log("\nSales search: dates, status, method, sort");
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const waiting = (await sell({ status: "pending" })).json.sale;
  const part = (await sell({ status: "pending" })).json.sale;
  await dana.post("/api/payments", { sourceType: "sale", sourceId: part.id, amount: (part.totalCents / 200).toFixed(2), method: "cash" });
  r = await dana.get(`/api/reports/sales?from=${today}&to=${today}`);
  check("today's sales listed with counts per status", r.status === 200 && r.json.sales.length >= 4 && r.json.summary.paid.count >= 1, r.json?.summary);
  r = await dana.get(`/api/reports/sales?from=${today}&to=${today}&status=refunded`);
  check("refunded filter", r.json.sales.length >= 1 && r.json.sales.every((s) => s.status === "refunded"), r.json.sales.map((s) => s.status));
  r = await dana.get(`/api/reports/sales?from=${today}&to=${today}&status=waiting`);
  check("waiting filter: unpaid only", r.json.sales.some((s) => s.id === waiting.id) && r.json.sales.every((s) => s.status === "pending" && s.paidCents === 0), r.json.sales.map((s) => [s.status, s.paidCents]));
  r = await dana.get(`/api/reports/sales?from=${today}&to=${today}&status=part_paid`);
  check("part-paid filter", r.json.sales.some((s) => s.id === part.id) && r.json.sales.every((s) => s.paidCents > 0 && s.status === "pending"), r.json.sales.map((s) => [s.reference, s.paidCents]));
  r = await dana.get(`/api/reports/sales?from=${today}&to=${today}&status=paid&method=mobile_money`);
  check("paid + mobile money filter", r.json.sales.some((s) => s.id === s2.id) && r.json.sales.every((s) => s.method === "mobile_money" && s.status === "paid"), r.json.sales.map((s) => s.method));
  r = await dana.get(`/api/reports/sales?from=${today}&to=${today}&sort=amount`);
  const amounts = r.json.sales.map((s) => s.totalCents);
  check("sorted by amount", amounts.every((a, i) => i === 0 || amounts[i - 1] >= a), amounts);
  r = await dana.get(`/api/reports/sales?q=${encodeURIComponent(s2.reference)}`);
  check("search by sale number", r.json.sales.length === 1 && r.json.sales[0].id === s2.id, r.json.sales.length);
  r = await dana.get(`/api/reports/sales?from=${today}&to=${today}`);
  check("sales in Z-0001 marked closed, new ones open", r.json.sales.find((s) => s.id === s1.id)?.closed === true && r.json.sales.find((s) => s.id === waiting.id)?.closed === false, null);
  r = await dana.get(`/api/reports/sales?status=approved`);
  check("unknown status refused", r.status === 422, r.status);
  r = await dana.get(`/api/reports/sales?from=2026-12-20&to=2026-12-01`);
  check("end date before start refused", r.status === 422, r.status);
  r = await lena.get(`/api/reports/sales?q=${encodeURIComponent(s2.reference)}`);
  check("another company can't find these sales", r.json.sales.length === 0, r.json.sales.length);

  console.log("\nOwner: MoMo Pay code for plans");
  r = await dana.patch("/api/admin/settings", { momo: { payCode: "123456" } });
  check("only the platform owner sets the MoMo code", r.status === 403, r.status);
  r = await dana.post("/api/subscription", { plan: "pro", billingCycle: "monthly", method: "momo_ussd", momoPhone: "0788123456", transactionId: "ABC12345678" });
  check("paying by MoMo code is off until the owner sets it", r.status === 409, r.status);
  r = await owner.patch("/api/admin/settings", { momo: { payCode: "12ab" } });
  check("bad MoMo Pay code refused", r.status === 422, r.status);
  r = await owner.patch("/api/admin/settings", { momo: { phone: "0712345" } });
  check("bad MoMo number refused", r.status === 422, r.status);
  r = await owner.patch("/api/admin/settings", { momo: { payUssd: "*182*8*1#" } });
  check("dial code without {code} refused", r.status === 422, r.status);
  r = await owner.patch("/api/admin/settings", { momo: { payCode: "123456", phone: "+250 788 555 444", name: "Itekadeck Ltd", usdRate: "1450" } });
  check("owner saves MoMo code, number, name and rate", r.status === 200 && r.json.momo.enabled && r.json.momo.payCode === "123456" && r.json.momo.phone === "0788555444" && r.json.momo.payUssd === "*182*8*1*{code}#", r.json?.momo);
  r = await dana.get("/dashboard/subscription");
  check("plan page offers 'MoMo code' with the dial code", r.status === 200 && r.text.includes("123456") && r.text.includes("*182*8*1*{code}#"), r.status);

  console.log("\nA company pays a plan by MoMo code");
  r = await dana.post("/api/subscription", { plan: "pro", billingCycle: "monthly", method: "momo_ussd", momoPhone: "0788123", transactionId: "ABC12345678" });
  check("payer number must be a Rwandan MoMo number", r.status === 422, r.status);
  r = await dana.post("/api/subscription", { plan: "pro", billingCycle: "monthly", method: "momo_ussd", momoPhone: "0788123456", transactionId: "x" });
  check("transaction ID must look real", r.status === 422, r.status);
  const planBefore = (await dana.get("/api/org")).json.orgs[0].plan;
  r = await dana.post("/api/subscription", { plan: "business", billingCycle: "monthly", method: "momo_ussd", momoPhone: "0788123456", transactionId: "TX9988776655" });
  check("payment saved as waiting, with the RWF amount", r.status === 201 && r.json.status === "pending_review" && / RWF$/.test(r.json.localAmount), r.json);
  const payA = r.json.paymentId;
  check("plan isn't switched on before approval", (await dana.get("/api/org")).json.orgs[0].plan === planBefore, null);
  r = await dana.post("/api/subscription", { plan: "business", billingCycle: "monthly", method: "momo_ussd", momoPhone: "0788123456", transactionId: "TX9988776655" });
  check("the same MoMo transaction can't be sent twice", r.status === 409, r.status);
  r = await lena.post("/api/subscription", { plan: "pro", billingCycle: "yearly", method: "momo_ussd", momoPhone: "0722000111", transactionId: "FAKE000111" });
  const payB = r.json.paymentId;
  check("a second company sends one too", r.status === 201, r.status);

  console.log("\nOwner reviews: dates, status, approve / reject / refund");
  r = await dana.get("/api/admin/plan-payments");
  check("only the owner sees plan payments", r.status === 403, r.status);
  r = await owner.get("/api/admin/plan-payments?status=waiting");
  check("waiting list has both, with count", r.status === 200 && r.json.waitingCount >= 2 && [payA, payB].every((id) => r.json.payments.some((p) => p.id === id)), r.json?.waitingCount);
  const rowA = r.json.payments.find((p) => p.id === payA);
  check("row shows company, phone, transaction ID and RWF", rowA && rowA.orgName && rowA.payerPhone === "0788123456" && rowA.transactionId === "TX9988776655" && / RWF$/.test(rowA.localAmount), rowA);
  r = await owner.get(`/api/admin/plan-payments?status=all&from=${today}&to=${today}&method=momo_ussd&q=TX99887`);
  check("search by transaction ID + dates + method", r.json.payments.length === 1 && r.json.payments[0].id === payA, r.json.payments.length);
  r = await owner.get(`/api/admin/plan-payments?from=2020-01-01&to=2020-01-31`);
  check("dates with no payments → empty", r.json.payments.length === 0, r.json.payments.length);
  r = await owner.get(`/api/admin/plan-payments?status=paid`);
  check("unknown status refused", r.status === 422, r.status);

  r = await owner.patch("/api/admin/plan-payments", { id: payB, action: "reject" });
  check("reject needs a reason", r.status === 422, r.status);
  r = await owner.patch("/api/admin/plan-payments", { id: payB, action: "reject", note: "No MoMo payment with this ID" });
  check("owner rejects the fake one", r.status === 200 && r.json.status === "rejected", r.json);
  r = await owner.patch("/api/admin/plan-payments", { id: payB, action: "approve" });
  check("a rejected payment can't then be approved", r.status === 409, r.status);
  r = await owner.patch("/api/admin/plan-payments", { id: payA, action: "refund" });
  check("can't refund before approving", r.status === 409, r.status);
  const [a1, a2] = await Promise.all([owner.patch("/api/admin/plan-payments", { id: payA, action: "approve" }), owner.patch("/api/admin/plan-payments", { id: payA, action: "approve" })]);
  check("approving twice at once: only one wins", [a1.status, a2.status].sort().join() === "200,409", [a1.status, a2.status]);
  check("approved → company is on Business", (await dana.get("/api/org")).json.orgs[0].plan === "business", null);
  r = await owner.get(`/api/admin/plan-payments?status=approved&q=TX99887`);
  check("approved filter shows it", r.json.payments.length === 1 && r.json.payments[0].status === "succeeded", r.json.payments);
  r = await owner.get(`/api/admin/plan-payments?status=rejected`);
  check("rejected filter shows the fake with its reason", r.json.payments.some((p) => p.id === payB && p.reviewNote === "No MoMo payment with this ID"), null);
  r = await dana.get("/dashboard/subscription");
  check("company sees the payment in its history as 'MoMo code'", r.status === 200 && r.text.includes("MoMo code") && r.text.includes("Succeeded"), null);
  r = await owner.patch("/api/admin/plan-payments", { id: payA, action: "refund" });
  check("owner refunds it", r.status === 200 && r.json.status === "refunded", r.json);
  check("refunded → company back on Starter", (await dana.get("/api/org")).json.orgs[0].plan === "free", null);
  r = await owner.get(`/api/admin/plan-payments?status=refunded`);
  check("refunded filter shows it", r.json.payments.some((p) => p.id === payA), null);
  r = await dana.post("/api/subscription", { plan: "business", billingCycle: "monthly", method: "momo_ussd", momoPhone: "0788123456", transactionId: "TX9988776655" });
  check("a refunded transaction ID can't be reused", r.status === 409, r.status);
  r = await lena.post("/api/subscription", { plan: "pro", billingCycle: "yearly", method: "momo_ussd", momoPhone: "0722000111", transactionId: "FAKE000111" });
  check("a rejected transaction ID can be sent again (typo fixed)", r.status === 201, r.status);

  r = await owner.patch("/api/admin/settings", { momo: { payCode: "", phone: "" } });
  check("owner can switch MoMo code paying off", r.status === 200 && r.json.momo.enabled === false, r.json?.momo);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
