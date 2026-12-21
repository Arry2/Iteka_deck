#!/usr/bin/env node
/**
 * 2.22 checks: customer credit (ideni) — credit limits, owner override, the
 * debtors list with aging, one payment clearing the oldest debts first, and the
 * customer statement. Run against a server started with SEED_DEMO_DATA=true
 * REQUIRE_2FA=off on a FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/credit-test.mjs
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
  console.log(`Customer credit test (2.22) → ${BASE}\n`);
  const dana = await new Client().login("dana@saledeck.io");
  const ravi = await new Client().login("ravi@saledeck.io");
  const lena = await new Client().login("lena@saledeck.io");
  let r;

  const item = (await dana.get("/api/products")).json.products.find((p) => p.status === "active" && p.stockQty >= 30);
  r = await dana.post("/api/customers", { name: "Mukamana Credit Shop", phone: "0788 765 432", email: "mukamana@example.com" });
  const cust = r.json.customer;
  check("new customer created", r.status === 201 && cust?.id, r.json);
  const sale = (extra = {}) => dana.post("/api/sales", { customerId: cust.id, status: "pending", paymentMethod: "cash", items: [{ productId: item.id, quantity: 1 }], ...extra });

  console.log("Credit limits");
  r = await ravi.patch(`/api/customers/${cust.id}`, { name: cust.name, phone: cust.phone, creditLimit: "1000" });
  check("staff can't set a credit limit", r.status === 403, r.status);
  r = await ravi.patch(`/api/customers/${cust.id}`, { name: cust.name, phone: cust.phone, notes: "Pays on Fridays" });
  check("staff can still edit the customer", r.status === 200, r.status);
  r = await dana.patch(`/api/customers/${cust.id}`, { name: cust.name, phone: cust.phone, creditLimit: "abc" });
  check("a bad limit is refused", r.status === 422, r.status);
  const first = (await sale()).json.sale;
  check("unpaid sale with no limit set is fine", first && first.status === "pending", first);
  const one = first.totalCents;
  r = await dana.patch(`/api/customers/${cust.id}`, { name: cust.name, phone: cust.phone, creditLimit: ((one * 2.5) / 100).toFixed(2) });
  check("owner sets a limit of 2.5 sales", r.status === 200 && r.json.customer.creditLimitCents === Math.round(one * 2.5), r.json?.customer?.creditLimitCents);
  r = await sale();
  check("second unpaid sale fits under the limit", r.status === 201, r.status);
  const second = r.json.sale;
  r = await sale();
  check("third would go over: refused with the amounts", r.status === 409 && r.json.code === "credit_limit" && /already owes/.test(r.json.error), r.json);
  r = await ravi.post("/api/sales", { customerId: cust.id, status: "pending", items: [{ productId: item.id, quantity: 1 }], overrideCredit: true });
  check("staff can't override the limit", r.status === 409, r.status);
  r = await sale({ status: "paid" });
  check("a paid sale is always fine", r.status === 201, r.status);
  r = await sale({ overrideCredit: true });
  check("owner can allow it on purpose", r.status === 201, r.status);
  const third = r.json.sale;
  r = await dana.get("/api/customers");
  const listed = r.json.customers.find((c) => c.id === cust.id);
  check("customer list shows what they owe and their limit", Number(listed.owedCents) === one * 3 && listed.creditLimitCents === Math.round(one * 2.5), { owed: listed?.owedCents, limit: listed?.creditLimitCents });

  console.log("\nDebtors list");
  r = await dana.get("/api/credit");
  const d = r.json.debtors.find((x) => x.customerId === cust.id);
  check("customer is in the debtors list", r.status === 200 && d && d.owedCents === one * 3 && d.openCount === 3, d);
  check("…marked over their limit", d.overLimit === true && r.json.totals.overLimit >= 1, d?.overLimit);
  check("…owed for 0 days, in the 0–30 bucket", d.oldestAgeDays === 0 && d.aging.d0_30 === one * 3, d?.aging);
  check("totals add up", r.json.totals.owedCents === r.json.debtors.reduce((s, x) => s + x.owedCents, 0), null);
  r = await lena.get("/api/credit");
  check("another company doesn't see this customer", !r.json.debtors.some((x) => x.customerId === cust.id), null);

  console.log("\nOne payment clears the oldest first");
  r = await dana.post(`/api/customers/${cust.id}/payments`, { amount: ((one * 3 + 100) / 100).toFixed(2), method: "cash" });
  check("more than they owe is refused", r.status === 422, r.status);
  r = await dana.post(`/api/customers/${cust.id}/payments`, { amount: "-5" });
  check("negative amount refused", r.status === 422, r.status);
  r = await lena.post(`/api/customers/${cust.id}/payments`, { amount: "1" });
  check("another company can't take a payment for them", r.status === 404 || r.status === 409, r.status);
  const pay = one + Math.round(one / 2);
  r = await ravi.post(`/api/customers/${cust.id}/payments`, { amount: (pay / 100).toFixed(2), method: "mobile_money", reference: "MP-778899" });
  check("cashier takes 1½ sales' worth", r.status === 201 && r.json.applied.length === 2, r.json);
  check("oldest sale paid in full, next one part-paid", r.json.applied[0].reference === first.reference && r.json.applied[0].balanceCents === 0 && r.json.applied[1].reference === second.reference && r.json.applied[1].balanceCents === one - Math.round(one / 2), r.json.applied);
  check("still owes the rest", r.json.owedAfterCents === one * 3 - pay, r.json.owedAfterCents);
  r = await dana.get(`/api/sales/${first.id}`);
  check("oldest sale is now marked paid", (r.json.sale ?? r.json).status === "paid", r.json?.sale?.status);
  r = await dana.get("/api/reports/day");
  check("the payment counts as MoMo received today", r.json.totals.received.mobile_money >= pay, r.json.totals.received);

  console.log("\nStatement");
  r = await dana.get(`/api/customers/${cust.id}/statement`);
  const st = r.json;
  check("statement balance = what they owe", r.status === 200 && st.owedCents === one * 3 - pay && st.lines.at(-1).balanceCents === st.owedCents, { owed: st?.owedCents, last: st?.lines?.at(-1) });
  check("lists sales and payments", st.lines.filter((l) => l.description === "Sale").length === 4 && st.lines.some((l) => /Payment \(mobile money\)/.test(l.description)), st.lines.map((l) => l.description));
  r = await dana.patch(`/api/sales/${third.id}`, { status: "refunded" });
  r = await dana.get(`/api/customers/${cust.id}/statement`);
  check("a refund takes the unpaid sale off the balance", r.json.owedCents === one * 2 - pay && r.json.lines.some((l) => l.description === "Refunded"), r.json.owedCents);
  check("…and the running balance still matches", r.json.lines.at(-1).balanceCents === r.json.owedCents, r.json.lines.at(-1));
  r = await dana.get(`/statement/${cust.id}`);
  check("printable statement with WhatsApp reminder", r.status === 200 && r.text.includes("Statement") && r.text.includes("wa.me/250788765432"), r.status);
  r = await lena.get(`/statement/${cust.id}`);
  check("another company can't open the statement", isNotFound(r), r.status);
  r = await lena.get(`/api/customers/${cust.id}/statement`);
  check("…nor its data", r.status === 404, r.status);

  console.log("\nNo credit at all");
  r = await dana.patch(`/api/customers/${cust.id}`, { name: cust.name, phone: cust.phone, creditLimit: "0" });
  check("owner sets limit 0", r.status === 200 && r.json.customer.creditLimitCents === 0, r.json?.customer);
  r = await sale();
  check("now any unpaid sale is refused", r.status === 409 && /can't buy on credit/.test(r.json.error), r.json);
  r = await dana.patch(`/api/sales/${second.id}`, { items: [{ productId: item.id, quantity: 3 }] });
  check("adding items to an unpaid sale is refused too", r.status === 409 && r.json.code === "credit_limit", r.json);
  r = await dana.patch(`/api/sales/${second.id}`, { notes: "Will pay Friday" });
  check("…but a note is fine (no new debt)", r.status === 200, r.status);
  r = await dana.patch(`/api/customers/${cust.id}`, { name: cust.name, phone: cust.phone, creditLimit: "" });
  check("empty limit = no limit again", r.status === 200 && r.json.customer.creditLimitCents === null, r.json?.customer);
  r = await sale();
  check("unpaid sale allowed again", r.status === 201, r.status);

  console.log("\nPages");
  r = await dana.get("/dashboard/credit");
  check("Customer credit page opens", r.status === 200 && r.text.includes("Customer credit"), r.status);
  r = await dana.get("/dashboard");
  check("menu shows Customer credit", r.text.includes("/dashboard/credit"), null);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
