#!/usr/bin/env node
/**
 * Tax receipts (EBM), exchange rates, foreign-currency payments, WhatsApp
 * ordering and QR codes. Needs the mock VSDC + rate feed:
 *   node scripts/mock-vsdc.mjs 4020 &
 * and a server started on a FRESH database with SEED_DEMO_DATA=true
 * REQUIRE_2FA=off CRON_SECRET=test-cron-secret-0123456789
 * FX_FEED_URL=http://127.0.0.1:4020/v6/latest, then:
 *   BASE_URL=http://localhost:3000 node scripts/selling-tools-test.mjs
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
    this.ip = ip ?? `10.61.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;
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
    return { status: res.status, json, text: text.replace(/<!-- -->/g, ""), headers: res.headers };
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

const MOCK = process.env.MOCK_URL ?? "http://127.0.0.1:4020";
const mock = (p) => fetch(MOCK + p, { method: p === "/_last" ? "GET" : "POST" }).then((r) => r.json());

async function main() {
  console.log(`Selling tools test → ${BASE}\n`);
  const dana = await new Client().login("dana@saledeck.io"); // Northwind owner, USD, 8% tax
  const ravi = await new Client().login("ravi@saledeck.io"); // Northwind staff
  const lena = await new Client().login("lena@saledeck.io"); // Kigali Electronics

  console.log("Settings for the new features");
  let r = await dana.get("/api/settings/features");
  check("features start switched off", r.status === 200 && r.json.features.ebmMode === "off" && r.json.features.whatsappOrdering === false, r.json);
  r = await ravi.patch("/api/settings/features", { ebmMode: "training" });
  check("staff can't change tax receipt settings", r.status === 403, r.status);
  r = await dana.patch("/api/settings/features", { ebmMode: "nonsense" });
  check("unknown mode refused", r.status === 422, r.status);
  r = await dana.patch("/api/settings/features", { ebmMode: "live" });
  check("live mode needs TIN, VSDC and device", r.status === 422 && /TIN/.test(r.json?.error), r.json);
  r = await dana.patch("/api/settings/features", { ebmMode: "training" });
  check("training mode turns on", r.status === 200 && r.json.features.ebmMode === "training", r.json);
  r = await dana.get("/api/settings");
  check("company settings untouched", r.status === 200 && r.json.settings.companyName === "Northwind Traders", r.json);

  console.log("Tax bands");
  const products = (await dana.get("/api/products")).json.products;
  const b = products.find((p) => p.status === "active" && p.shopPublished && p.stockQty > 30);
  r = await dana.post("/api/products", { sku: "EXEMPT-1", name: "Exempt seeds", category: "Farm", unit: "pcs", cost: "2.00", price: "10.00", stockQty: 50, reorderLevel: 1, taxType: "A" });
  const a = r.json?.product;
  check("product saved with tax band A", r.status === 201 && a?.taxType === "A", r.json);
  r = await dana.post("/api/products", { sku: "ODD-1", name: "Odd band", category: "Farm", unit: "pcs", cost: "1", price: "5", stockQty: 5, reorderLevel: 1, taxType: "Z" });
  check("unknown band falls back to B", r.status === 201 && r.json.product.taxType === "B", r.json?.product?.taxType);
  r = await dana.patch(`/api/products/${a.id}`, { sku: "EXEMPT-1", name: "Exempt seeds", category: "Farm", unit: "pcs", cost: "2.00", price: "10.00", stockQty: 50, reorderLevel: 1 });
  check("editing a product keeps its band", r.status === 200 && r.json.product.taxType === "A", r.json?.product?.taxType);

  console.log("Training receipts");
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "cash", items: [{ productId: a.id, quantity: 1 }, { productId: b.id, quantity: 1 }] });
  const s1 = r.json?.sale;
  const expectTax = Math.round(b.priceCents * 0.08);
  check("only band B items are taxed", r.status === 201 && s1.taxCents === expectTax && s1.totalCents === 1000 + b.priceCents + expectTax, { tax: s1?.taxCents, expectTax });
  const t1 = r.json?.taxReceipt;
  check("paid sale gets a training receipt", t1 && t1.type === "TS" && t1.status === "training" && t1.number === 1, t1);
  r = await dana.get(`/receipt/${t1.id}`);
  check("receipt page says training, not a tax receipt", r.status === 200 && r.text.includes("TRAINING MODE") && r.text.includes("NOT A TAX RECEIPT") && r.text.includes("data:image/png;base64"), r.status);
  check("receipt shows band totals", r.text.includes("TOTAL A") && r.text.includes("TOTAL B-8%"), r.text.match(/TOTAL [A-D][^<]*/g));
  r = await dana.post(`/api/sales/${s1.id}/tax-receipt`, {});
  check("issuing again returns the same receipt", r.status === 200 && r.json.receipt.number === 1, r.json);
  r = await lena.get(`/receipt/${t1.id}`);
  check("another company can't open the receipt", !r.text.includes("Exempt seeds"), r.status);
  r = await dana.post("/api/sales", { status: "pending", paymentMethod: "cash", items: [{ productId: b.id, quantity: 1 }] });
  const pend = r.json.sale;
  check("pending sale gets no receipt", r.status === 201 && r.json.taxReceipt === null, r.json.taxReceipt);
  r = await dana.post(`/api/sales/${pend.id}/tax-receipt`, {});
  check("no receipt until paid", r.status === 409, r.status);
  r = await dana.patch(`/api/sales/${pend.id}`, { status: "paid" });
  check("marking paid keeps the totals", r.status === 200 && r.json.sale.totalCents === pend.totalCents, [r.json?.sale?.totalCents, pend.totalCents]);
  r = await dana.post(`/api/sales/${pend.id}/tax-receipt`, {});
  check("marking paid issued receipt 2", r.status === 200 && r.json.receipt.number === 2, r.json);
  r = await dana.patch(`/api/sales/${s1.id}`, { status: "refunded" });
  check("refund keeps the banded tax", r.status === 200 && r.json.sale.taxCents === expectTax, [r.json?.sale?.taxCents, expectTax]);
  r = await dana.get(`/invoice/${s1.docId}`);
  check("sale page lists sale and refund receipts", r.text.includes("Tax receipt 1") && r.text.includes("Tax receipt 3") && r.text.includes("(refund)"), r.text.match(/Tax receipt \d[^<]*/g));
  check("invoice has a QR code to the online copy", r.text.includes("Scan to see"), null);

  console.log("Live receipts through the VSDC");
  const set = (await dana.get("/api/settings")).json.settings;
  await dana.patch("/api/settings", { ...set, taxId: "100200300" });
  r = await dana.patch("/api/settings/features", { ebmVsdcUrl: "ftp://bad" });
  check("VSDC address must be http(s)", r.status === 422, r.status);
  r = await dana.patch("/api/settings/features", { ebmMode: "live", ebmVsdcUrl: MOCK, ebmDeviceNo: "DEV-001", ebmBranchId: "00" });
  check("live mode turns on with TIN, VSDC and device", r.status === 200 && r.json.features.ebmMode === "live", r.json);
  r = await dana.patch("/api/settings/features", { action: "test_vsdc" });
  check("test connection reaches the VSDC", r.status === 200 && r.json.ok === true, r.json);
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "card", customerTin: "123456789", items: [{ productId: a.id, quantity: 2 }, { productId: b.id, quantity: 1 }] });
  const t4 = r.json?.taxReceipt;
  check("live receipt is signed", r.status === 201 && t4?.type === "NS" && t4.status === "signed", t4);
  const sent = await mock("/_last");
  check("VSDC got TIN, branch, band totals and items", sent.tin === "100200300" && sent.bhfId === "00" && sent.custTin === "123456789" && sent.pmtTyCd === "05" && sent.taxblAmtA === 20 && sent.itemList?.length === 2, sent);
  r = await dana.get(`/receipt/${t4.id}`);
  check("signed receipt shows SDC data, no training mark", r.text.includes("SDC010000001") && r.text.includes("SIGN") && !r.text.includes("TRAINING MODE") && r.text.includes("123456789"), r.status);
  await mock("/_down");
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "cash", items: [{ productId: b.id, quantity: 1 }] });
  const s5 = r.json?.sale;
  check("VSDC down: the sale still goes through", r.status === 201 && r.json.taxReceipt?.status === "failed", r.json?.taxReceipt);
  r = await dana.get(`/receipt/${r.json.taxReceipt.id}`);
  check("unsigned receipt says it isn't valid yet", r.text.includes("NOT SIGNED YET"), null);
  await mock("/_up");
  r = await dana.post(`/api/sales/${s5.id}/tax-receipt`, {});
  check("retry signs the same receipt", r.status === 200 && r.json.receipt.status === "signed" && r.json.receipt.number === 5, r.json);
  r = await ravi.post(`/api/sales/${s5.id}/tax-receipt`, {});
  check("staff who sell can reprint/issue", r.status === 200, r.status);

  console.log("Exchange rates");
  r = await ravi.get("/api/exchange-rates");
  check("staff can read rates", r.status === 200 && r.json.base === "USD" && r.json.rates.length === 0, r.json);
  r = await ravi.post("/api/exchange-rates", { action: "refresh" });
  check("staff can't change rates", r.status === 403, r.status);
  r = await dana.post("/api/exchange-rates", { action: "refresh" });
  const eur = r.json?.rates?.find((x) => x.currency === "EUR");
  check("market rates load (no USD against itself)", r.status === 200 && r.json.rates.length === 5 && !r.json.rates.some((x) => x.currency === "USD") && Math.abs(Number(eur.rate) - 1 / 0.9177) < 1e-6, r.json);
  r = await dana.post("/api/exchange-rates", { action: "market", currency: "RWF" });
  const rwf = r.json?.rates?.find((x) => x.currency === "RWF");
  check("add a currency at the market rate", r.status === 200 && Math.abs(Number(rwf.rate) - 1 / 1450) < 1e-9, rwf);
  r = await dana.post("/api/exchange-rates", { action: "set", currency: "EUR", rate: "1.1" });
  check("typed rate is kept as manual", r.status === 200 && r.json.rates.find((x) => x.currency === "EUR").rate === "1.1" && r.json.rates.find((x) => x.currency === "EUR").source === "manual", r.json);
  r = await dana.post("/api/exchange-rates", { action: "refresh" });
  check("refresh doesn't overwrite a typed rate", r.json.rates.find((x) => x.currency === "EUR").rate === "1.1", r.json.rates);
  r = await dana.post("/api/exchange-rates", { action: "set", currency: "EUR", rate: "-3" });
  check("bad rate refused", r.status === 422, r.status);
  r = await dana.post("/api/exchange-rates", { action: "set", currency: "USD", rate: "1" });
  check("company currency can't have a rate", r.status === 422, r.status);
  r = await dana.post("/api/exchange-rates", { action: "remove", currency: "GBP" });
  check("remove a currency", r.status === 200 && !r.json.rates.some((x) => x.currency === "GBP"), r.json.rates);
  r = await dana.get("/dashboard/exchange-rates");
  check("exchange rates page loads", r.status === 200 && r.text.includes("Converter"), r.status);
  r = await new Client().get("/api/cron/reminders", { authorization: "Bearer test-cron-secret-0123456789" });
  check("daily job refreshes rates", r.status === 200 && r.json.fxCompanies >= 1, r.json);

  console.log("Paid in another currency");
  await dana.patch("/api/settings/features", { ebmMode: "off" });
  const price = b.priceCents + Math.round(b.priceCents * 0.08);
  const eurNeeded = Math.ceil(price / 1.1) / 100;
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "cash", fxCurrency: "EUR", fxAmount: String(eurNeeded + 5), items: [{ productId: b.id, quantity: 1 }] });
  check("sale stores currency, amount and rate", r.status === 201 && r.json.sale.fxCurrency === "EUR" && r.json.sale.fxAmountCents === Math.round((eurNeeded + 5) * 100) && r.json.sale.fxRate === "1.1" && r.json.taxReceipt === null, r.json?.sale);
  r = await dana.get(`/invoice/${r.json.sale.docId}?size=receipt`);
  check("receipt shows paid in EUR and change", r.text.includes("Paid in") && r.text.includes("EUR") && r.text.includes("Change due"), null);
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "cash", fxCurrency: "EUR", fxAmount: "0.5", items: [{ productId: b.id, quantity: 1 }] });
  check("short payment refused", r.status === 422, r.status);
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "cash", fxCurrency: "GBP", fxAmount: "999", items: [{ productId: b.id, quantity: 1 }] });
  check("currency without a rate refused", r.status === 422 && /GBP/.test(r.json?.error), r.json);

  console.log("WhatsApp ordering and website");
  r = await dana.patch("/api/settings/features", { whatsappOrdering: true });
  check("ordering needs a number", r.status === 422, r.status);
  r = await dana.patch("/api/settings/features", { whatsappNumber: "12" });
  check("bad number refused", r.status === 422, r.status);
  r = await dana.patch("/api/settings/features", { whatsappNumber: "0788 123 456", whatsappOrdering: true, shopCurrencies: ["RWF", "EUR", "XXX", "USD", "RWF"] });
  check("local number gets the country code; currencies cleaned", r.status === 200 && r.json.features.whatsappNumber === "250788123456" && r.json.features.shopCurrencies.join() === "RWF,EUR", r.json);
  r = await new Client().get("/shop/northwind");
  check("website has the WhatsApp button", r.status === 200 && r.text.includes("wa.me/250788123456"), null);
  check("website gets the approximate-price rates", r.text.includes('\\"currency\\":\\"RWF\\"') || r.text.includes('"currency":"RWF"'), null);
  const shopper = new Client();
  r = await shopper.post("/api/shop/northwind/order", { name: "Aline U", phone: "0788000111", fulfilment: "pickup", payment: "cash", via: "whatsapp", items: [{ productId: b.id, quantity: 1 }] });
  check("WhatsApp order is saved first, with its tracking link", r.status === 201 && /\/shop\/northwind\/track\?ref=/.test(r.json.trackUrl), r.json);
  const sales = (await dana.get("/api/sales")).json?.sales ?? [];
  const waSale = sales.find((x) => x.reference === r.json.reference);
  check("staff see it marked as a WhatsApp order", waSale && /^WhatsApp order/.test(waSale.notes ?? ""), waSale?.notes);
  r = await dana.patch("/api/settings/features", { whatsappOrdering: false, whatsappNumber: "" });
  check("WhatsApp can be switched off", r.status === 200 && r.json.features.whatsappNumber === "" && !r.json.features.whatsappOrdering, r.json);
  r = await new Client().get("/shop/northwind");
  check("button gone when switched off", !r.text.includes("wa.me/"), null);
  r = await dana.get("/dashboard/settings");
  check("settings page shows the new cards", r.status === 200 && r.text.includes("Tax receipts (RRA EBM)") && r.text.includes("WhatsApp, QR code and currencies"), r.status);

  console.log("Buyer TIN and phone on tax receipts");
  r = await dana.post("/api/customers", { name: "Umucyo Builders Ltd", phone: "0788 444 555", tier: "regular", tin: "102 345-678" });
  const biz = r.json?.customer;
  check("customer saved with TIN (spaces and dashes ignored)", r.status === 201 && biz?.tin === "102345678", r.json);
  r = await dana.post("/api/customers", { name: "Bad TIN", tin: "12345" });
  check("a TIN that isn't 9 digits is refused", r.status === 422 && /9 digits/.test(r.json?.error), r.json);
  r = await dana.patch(`/api/customers/${biz.id}`, { name: "Umucyo Builders Ltd", phone: "0788 444 555", tier: "vip" });
  check("editing a customer without the TIN keeps it", r.status === 200 && r.json.customer.tin === "102345678", r.json?.customer?.tin);
  await dana.patch("/api/settings/features", { ebmMode: "live", ebmVsdcUrl: MOCK, ebmDeviceNo: "DEV-001" });
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "cash", customerId: biz.id, items: [{ productId: b.id, quantity: 1 }] });
  const s7 = r.json?.sale; const t7 = r.json?.taxReceipt;
  let sent2 = await mock("/_last");
  check("receipt takes the customer's saved TIN", r.status === 201 && t7?.status === "signed" && sent2.custTin === "102345678" && sent2.custNm === "Umucyo Builders Ltd", { t7, custTin: sent2.custTin });
  check("the buyer's phone goes to the VSDC", sent2.receipt?.custMblNo === "0788444555", sent2.receipt);
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "cash", customerTin: "123 456 789", items: [{ productId: b.id, quantity: 1 }] });
  sent2 = await mock("/_last");
  check("walk-in: TIN typed at the till", r.status === 201 && r.json.sale.buyerTin === "123456789" && sent2.custTin === "123456789", sent2.custTin);
  r = await dana.post("/api/sales", { status: "paid", paymentMethod: "cash", customerTin: "12", items: [{ productId: b.id, quantity: 1 }] });
  check("bad TIN at the till refused, nothing recorded", r.status === 422, r.status);
  r = await dana.get(`/receipt/${t7.id}`);
  check("printed receipt shows TIN and phone", r.text.includes("102345678") && r.text.includes("0788444555"), null);

  console.log("Correcting buyer details on a signed receipt");
  r = await dana.post(`/api/sales/${s7.id}/tax-receipt`, { kind: "correct", customerTin: "987654321", customerPhone: "+250 788 999 000" });
  const fix = r.json;
  check("signed receipt cancelled with a refund receipt", r.status === 200 && fix.cancelled?.type === "NR" && fix.cancelled.status === "signed", fix);
  check("new receipt issued with the new TIN", fix.receipt?.type === "NS" && fix.receipt.revision === 1 && fix.receipt.customerTin === "987654321" && fix.receipt.number === fix.cancelled.number + 1, fix.receipt);
  sent2 = await mock("/_last");
  check("VSDC got the new TIN and phone", sent2.custTin === "987654321" && sent2.receipt?.custMblNo === "+250788999000", sent2);
  r = await dana.get(`/receipt/${fix.cancelled.id}`);
  check("refund receipt says which receipt it cancels", r.text.includes(`Cancels receipt ${t7.number}`), null);
  r = await dana.get(`/receipt/${fix.receipt.id}`);
  check("new receipt says which one it replaces", r.text.includes(`Replaces receipt ${t7.number}`), null);
  r = await dana.post(`/api/sales/${s7.id}/tax-receipt`, { kind: "correct", customerTin: "987654321", customerPhone: "+250 788 999 000" });
  check("same details again: nothing to correct", r.status === 409, r.status);
  r = await dana.post(`/api/sales/${s7.id}/tax-receipt`, { kind: "correct", customerTin: "98765" });
  check("bad TIN on a correction refused", r.status === 422, r.status);
  r = await dana.post(`/api/sales/${s7.docId}/tax-receipt`, {});
  check("the sale page's public id works too", r.status === 200 && r.json.receipt.number === fix.receipt.number, r.json);
  r = await dana.post(`/api/sales/${s7.id}/tax-receipt`, {});
  check("issuing again returns the corrected receipt", r.status === 200 && r.json.receipt.number === fix.receipt.number, r.json);
  r = await dana.patch(`/api/sales/${s7.id}`, { status: "refunded" });
  r = await dana.post(`/api/sales/${s7.id}/tax-receipt`, { kind: "refund" });
  check("a later refund cancels the corrected receipt", r.status === 200 && r.json.receipt.type === "NR" && r.json.receipt.revision === 1 && r.json.receipt.customerTin === "987654321", r.json);
  sent2 = await mock("/_last");
  check("refund points the VSDC at the receipt it cancels", sent2.rcptTyCd === "R" && sent2.orgInvcNo === fix.receipt.number, { orgInvcNo: sent2.orgInvcNo, want: fix.receipt.number });
  r = await dana.post(`/api/sales/${s7.id}/tax-receipt`, { kind: "correct", customerTin: "111111111" });
  check("a refunded sale can't be corrected", r.status === 409, r.status);
  r = await dana.get(`/invoice/${s7.docId}`);
  check("sale page lists all four receipts", (r.text.match(/Tax receipt \d+/g) ?? []).length === 4 && r.text.includes("(corrected)"), r.text.match(/Tax receipt \d+[^<]*/g));

  console.log("TIN at online checkout");
  r = await new Client().post("/api/shop/northwind/order", { name: "Kwizera J", phone: "0788 321 654", fulfilment: "pickup", payment: "cash", tin: "55-44-332", items: [{ productId: b.id, quantity: 1 }] });
  check("bad TIN at checkout refused", r.status === 422, r.status);
  r = await new Client().post("/api/shop/northwind/order", { name: "Kwizera J", phone: "0788 321 654", fulfilment: "pickup", payment: "cash", tin: "554 433 221", items: [{ productId: b.id, quantity: 1 }] });
  const ord = r.json;
  check("order placed with a TIN", r.status === 201, r.json);
  const ordSale = ((await dana.get("/api/sales")).json?.sales ?? []).find((x) => x.reference === ord.reference);
  check("the sale keeps the buyer's TIN", ordSale?.buyerTin === "554433221", ordSale?.buyerTin);
  r = await dana.patch(`/api/sales/${ordSale.id}`, { status: "paid" });
  r = await dana.post(`/api/sales/${ordSale.id}/tax-receipt`, {});
  check("its tax receipt carries the TIN", r.status === 200 && r.json.receipt.customerTin === "554433221" && r.json.receipt.status === "signed", r.json);
  await dana.patch("/api/settings/features", { ebmMode: "off" });

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log(failures.map((f) => `  - ${f}`).join("\n"));
    process.exit(1);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
