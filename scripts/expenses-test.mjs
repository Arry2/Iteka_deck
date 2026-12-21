#!/usr/bin/env node
/**
 * 2.21 checks: expenses (record, receipt photo, filters, void), cash expenses in
 * the Z report, and profit & loss in the period reports. Run against a server
 * started with SEED_DEMO_DATA=true REQUIRE_2FA=off on a FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/expenses-test.mjs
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

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const FAKE_PNG = `data:image/png;base64,${Buffer.from("<html><script>alert(1)</script></html>").toString("base64")}`;

async function main() {
  console.log(`Expenses & profit test (2.21) → ${BASE}\n`);
  const dana = await new Client().login("dana@saledeck.io");
  const ravi = await new Client().login("ravi@saledeck.io");
  const lena = await new Client().login("lena@saledeck.io");
  const moses = await new Client().login("moses@saledeck.io");
  const anon = new Client();
  let r;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

  console.log("Recording expenses");
  r = await anon.post("/api/expenses", { amount: "5000", category: "transport", description: "Moto", paymentMethod: "cash" });
  check("needs a login", r.status === 401, r.status);
  const base = { amount: "5000", category: "transport", description: "Moto to deliver INV-1204", paymentMethod: "cash" };
  for (const [label, patch] of [
    ["no amount", { amount: "" }],
    ["zero amount", { amount: "0" }],
    ["negative amount", { amount: "-500" }],
    ["text amount", { amount: "five" }],
    ["unknown category", { category: "party" }],
    ["no details", { description: "  " }],
    ["unknown payment method", { paymentMethod: "gold" }],
  ]) {
    r = await dana.post("/api/expenses", { ...base, ...patch });
    check(`refused: ${label}`, r.status === 422, r.status);
  }
  r = await dana.post("/api/expenses", { ...base, receipt: FAKE_PNG });
  check("refused: a web page disguised as a receipt photo", r.status === 422, r.status);
  r = await dana.post("/api/expenses", { ...base, paidTo: "Jean (moto)", receipt: PNG });
  check("owner records a cash expense with a receipt photo", r.status === 201 && r.json.expense.amountCents === 500000 && r.json.expense.receiptUrl, r.json);
  const e1 = r.json.expense;
  check("dated now, recorded by Dana", Math.abs(new Date(e1.spentAt).getTime() - Date.now()) < 120000 && e1.recordedByName === "Dana Whitmore", e1);
  r = await anon.get(e1.receiptUrl);
  check("receipt photo opens only with its signed link", r.status === 200, r.status);
  r = await anon.get(e1.receiptUrl.replace(/v=[^&]+/, "v=forged"));
  check("a forged photo link is refused", r.status === 404, r.status);
  r = await ravi.post("/api/expenses", { amount: "20,000", category: "utilities", description: "Electricity token", paymentMethod: "mobile_money" });
  check("a cashier (staff) can record an expense", r.status === 201 && r.json.expense.amountCents === 2000000, r.json);
  const e2 = r.json.expense;
  r = await dana.post("/api/expenses", { amount: "150000", category: "rent", description: "December rent", paymentMethod: "bank", paidTo: "Landlord" });
  const e3 = r.json.expense;
  r = await moses.post("/api/expenses", { amount: "40000", category: "fuel", description: "Diesel for RAC 123B", paymentMethod: "cash" });
  check("a vehicle-hire company records fuel", r.status === 201, r.status);

  console.log("\nListing and filters");
  r = await dana.get(`/api/expenses?from=${today}&to=${today}`);
  check("today's expenses with total and categories", r.status === 200 && r.json.count === 3 && r.json.totalCents === 500000 + 2000000 + 15000000 && r.json.byCategory[0].id === "rent", r.json);
  r = await dana.get(`/api/expenses?category=utilities`);
  check("filter by category", r.json.expenses.length === 1 && r.json.expenses[0].id === e2.id, r.json.expenses.length);
  r = await dana.get(`/api/expenses?method=cash`);
  check("filter by payment method", r.json.expenses.every((x) => x.method === "cash") && r.json.expenses.some((x) => x.id === e1.id), r.json.expenses.map((x) => x.method));
  r = await dana.get(`/api/expenses?q=landlord`);
  check("search details or paid-to", r.json.expenses.length === 1 && r.json.expenses[0].id === e3.id, r.json.expenses.length);
  r = await dana.get(`/api/expenses?category=party`);
  check("unknown category filter refused", r.status === 422, r.status);
  r = await lena.get(`/api/expenses?q=landlord`);
  check("another company can't see them", r.json.expenses.length === 0, r.json.expenses.length);
  r = await dana.get(`/api/expenses?q=diesel`);
  check("…and Dana can't see the hire company's fuel", r.json.expenses.length === 0, r.json.expenses.length);

  console.log("\nVoiding");
  r = await ravi.del(`/api/expenses/${e3.id}`);
  check("staff can't void", r.status === 403, r.status);
  r = await dana.req("DELETE", `/api/expenses/${e3.id}`, {});
  check("voiding needs a reason", r.status === 422, r.status);
  r = await dana.req("DELETE", `/api/expenses/${e3.id}`, { reason: "Paid next month instead" });
  check("owner voids the rent entry", r.status === 200, r.status);
  r = await dana.req("DELETE", `/api/expenses/${e3.id}`, { reason: "again" });
  check("can't void twice", r.status === 409, r.status);
  r = await dana.get(`/api/expenses?from=${today}&to=${today}`);
  check("voided expense left out of the totals", r.json.count === 2 && r.json.totalCents === 2500000, r.json.totalCents);
  r = await dana.get(`/api/expenses?voided=1`);
  check("…and listed under voided, with who and why", r.json.expenses.some((x) => x.id === e3.id && x.voidReason === "Paid next month instead" && x.voidedByName === "Dana Whitmore"), null);
  r = await lena.req("DELETE", `/api/expenses/${e1.id}`, { reason: "x" });
  check("another company can't void Dana's expense", r.status === 404, r.status);

  console.log("\nCash expenses in the Z report");
  r = await dana.get("/api/reports/day");
  const x = r.json.totals;
  check("X report counts today's expenses by method", x.expensesCents === 2500000 && x.expensesByMethod.cash === 500000 && x.expensesByMethod.mobile_money === 2000000, { e: x.expensesCents, m: x.expensesByMethod });
  check("cash expected = cash in − cash refunds − cash expenses", r.json.cashExpectedCents === x.received.cash - x.refundedMoney.cash - 500000, { exp: r.json.cashExpectedCents, cash: x.received.cash });
  r = await dana.post("/api/reports/day", { cashCounted: (r.json.cashExpectedCents / 100).toFixed(2) });
  check("counting exactly that closes the day as correct", r.status === 201 && r.json.closing.differenceCents === 0, r.json);
  const zId = r.json.closing.id;
  r = await dana.get(`/reports/z/${zId}`);
  check("printed Z report lists the expenses", r.status === 200 && r.text.includes("Expenses paid"), r.status);
  r = await dana.req("DELETE", `/api/expenses/${e1.id}`, { reason: "late" });
  check("an expense in a closed day can't be voided", r.status === 409 && r.json.code === "day_closed", r.json);
  r = await dana.get(`/api/expenses?from=${today}&to=${today}`);
  check("expenses in a closed day show as closed", r.json.expenses.every((x) => x.closed), r.json.expenses.map((x) => x.closed));

  console.log("\nProfit and loss");
  r = await dana.get(`/api/reports/summary?period=month&year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
  const t = r.json.report.totals;
  check("month report includes the expenses", t.expensesCents === 2500000 && t.expensesByCategory.length === 2, t.expensesByCategory);
  check("gross profit = sales without tax − cost of goods", t.grossProfitCents === t.revenueExTaxCents - t.costOfSalesCents, t);
  check("profit = gross profit − expenses", t.profitCents === t.grossProfitCents - t.expensesCents, null);
  check("sales without tax is below net sales", t.revenueExTaxCents < t.netSalesCents && t.revenueExTaxCents > 0, [t.revenueExTaxCents, t.netSalesCents]);
  const todayRow = r.json.report.rows.find((x) => x.key === today);
  check("today's row shows its expenses and profit", todayRow && todayRow.expensesCents === 2500000 && typeof todayRow.profitCents === "number", todayRow);
  check("days add up to the month's profit", r.json.report.rows.reduce((s, x) => s + x.profitCents, 0) === t.profitCents, null);
  r = await dana.get(`/api/reports/summary?period=month&year=${now.getFullYear()}&month=${now.getMonth() + 1}&format=csv`);
  check("Excel download has profit and loss and categories", r.text.includes("Profit and loss") && r.text.includes("Electricity & water") && r.text.includes("Expenses,"), r.status);
  r = await dana.get(`/reports/period?period=month&year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
  check("printed report shows profit and loss", r.status === 200 && r.text.includes("Profit and loss") && r.text.includes("Expenses by category"), r.status);
  r = await moses.get(`/api/reports/summary?period=month&year=${now.getFullYear()}&month=${now.getMonth() + 1}`);
  check("the hire company's profit counts its fuel", r.status === 200 && r.json.report.totals.expensesCents === 4000000, r.json?.report?.totals?.expensesCents);

  console.log("\nPages");
  r = await dana.get("/dashboard/expenses");
  check("Expenses page opens", r.status === 200 && r.text.includes("Record an expense"), r.status);
  r = await dana.get("/dashboard");
  check("menu shows Expenses", r.text.includes("/dashboard/expenses"), null);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
