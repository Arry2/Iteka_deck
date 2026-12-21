#!/usr/bin/env node
/**
 * 2.23 checks: devices — product barcodes (unique per shop, scanned in), the
 * card approval code / MoMo transaction ID saved with a paid sale, and the Devices
 * and test-print pages. Byte-level printer/scale/scanner logic is covered by
 * scripts/devices-unit.test.ts (npx tsx). This file also runs that unit file. Run against a server started with SEED_DEMO_DATA=true
 * REQUIRE_2FA=off on a FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/devices-test.mjs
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
  console.log(`Devices test (2.23) → ${BASE}\n`);
  const dana = await new Client().login("dana@saledeck.io");
  const ravi = await new Client().login("ravi@saledeck.io");
  const lena = await new Client().login("lena@saledeck.io");
  let r;

  console.log("Product barcodes");
  const products = (await dana.get("/api/products")).json.products.filter((p) => p.status === "active" && p.stockQty >= 10);
  const [a, b] = products;
  const base = (p) => ({ sku: p.sku, name: p.name, price: (p.priceCents / 100).toFixed(2), cost: ((p.costCents ?? 0) / 100).toFixed(2), stockQty: p.stockQty, unit: p.unit, category: p.category ?? "", status: p.status, taxType: p.taxType ?? "B" });
  r = await dana.patch(`/api/products/${a.id}`, { ...base(a), barcode: " 6001234567890 " });
  check("barcode saved on a product (spaces trimmed)", r.status === 200 && r.json?.product?.barcode === "6001234567890", r.json);
  r = await dana.get("/api/products");
  check("product list returns the barcode", r.json.products.find((p) => p.id === a.id)?.barcode === "6001234567890");
  r = await dana.patch(`/api/products/${b.id}`, { ...base(b), barcode: "6001234567890" });
  check("the same barcode on a second product is refused", r.status === 409, r);
  r = await dana.patch(`/api/products/${b.id}`, { ...base(b), barcode: "60012 34<script>" });
  check("a barcode with odd characters is refused", r.status === 422, r.status);
  r = await dana.patch(`/api/products/${b.id}`, { ...base(b), barcode: "9".repeat(65) });
  check("an over-long barcode is refused", r.status === 422, r.status);
  r = await dana.post("/api/products", { sku: "SCAN-NEW-1", name: "Scanned soap", price: "1200", cost: "800", stockQty: 40, unit: "pcs", status: "active", barcode: "4006381333931" });
  check("new product with a barcode", r.status === 201 && r.json?.product?.barcode === "4006381333931", r.json);
  const soap = r.json?.product;
  r = await dana.post("/api/products", { sku: "SCAN-NEW-2", name: "Copy", price: "1", stockQty: 1, unit: "pcs", status: "active", barcode: "4006381333931" });
  check("a new product can't reuse a barcode", r.status === 409, r.status);
  r = await lena.post("/api/products", { sku: "LENA-SCAN", name: "Other shop item", price: "5", stockQty: 1, unit: "pcs", status: "active", barcode: "4006381333931" });
  check("another shop may use the same barcode", r.status === 201, r);
  r = await dana.post("/api/products", { sku: "SUGAR-G", name: "Sugar (loose)", price: "1.5", stockQty: 50000, unit: "g", status: "active", barcode: "2012345" });
  check("weighed product (unit g) with a scale code", r.status === 201 && r.json?.product?.unit === "g", r.json);
  r = await dana.patch(`/api/products/${b.id}`, { ...base(b), barcode: "" });
  check("a barcode can be cleared", r.status === 200 && r.json?.product?.barcode === null, r.json);

  console.log("\nPayment reference saved with a paid sale");
  r = await ravi.post("/api/sales", { status: "paid", paymentMethod: "card", items: [{ productId: soap.id, quantity: 2 }], paymentReference: "  APPR-445566 " });
  check("card sale saved", r.status === 201, r.json);
  const cardSale = r.json?.sale;
  r = await ravi.get(`/api/payments?sourceType=sale&sourceId=${cardSale?.id}`);
  const pay = r.json?.payments?.[0];
  check("approval code stored on the payment", pay?.reference === "APPR-445566" && pay?.method === "card", r.json);
  r = await ravi.post("/api/sales", { status: "paid", paymentMethod: "mobile_money", items: [{ productId: soap.id, quantity: 1 }], paymentReference: "MP261221.1043.A12345" });
  check("MoMo sale saved", r.status === 201 && r.json?.sale?.paymentMethod === "mobile_money", r.json);
  r = await ravi.get(`/api/payments?sourceType=sale&sourceId=${r.json?.sale?.id}`);
  check("MoMo transaction ID stored", r.json?.payments?.[0]?.reference === "MP261221.1043.A12345", r.json);
  r = await ravi.post("/api/sales", { status: "paid", paymentMethod: "cash", items: [{ productId: soap.id, quantity: 1 }], paymentReference: "x".repeat(81) });
  check("an over-long reference is refused", r.status === 422, r.status);
  r = await ravi.post("/api/sales", { status: "paid", paymentMethod: "cash", items: [{ productId: soap.id, quantity: 1 }] });
  check("no reference is fine", r.status === 201, r.status);
  r = await ravi.get(`/api/payments?sourceType=sale&sourceId=${r.json?.sale?.id}`);
  check("…and stores none", r.json?.payments?.[0]?.reference == null, r.json);

  console.log("\nPages");
  r = await ravi.get("/dashboard/devices");
  check("Devices page opens for staff", r.status === 200 && r.text.includes("Receipt printer") && r.text.includes("Cash drawer") && r.text.includes("Barcode scanner") && r.text.includes("Weighing scale"), r.status);
  r = await ravi.get("/devices-test");
  check("test-print page opens", r.status === 200 && r.text.includes("TEST RECEIPT"), r.status);
  r = await new Client().get("/dashboard/devices");
  check("Devices page needs sign-in", r.status >= 300 && r.status < 400, r.status);
  r = await ravi.get("/dashboard/sales");
  check("sale form loads with the scan box", r.status === 200, r.status);
  r = await ravi.get("/dashboard");
  check("menu shows Devices", r.text.includes("/dashboard/devices"));

  console.log("\nPrinter, drawer, scanner and scale logic (unit)");
  const { spawnSync } = await import("node:child_process");
  const unit = spawnSync("npx", ["tsx", "scripts/devices-unit.test.ts"], { encoding: "utf8" });
  const m = /(\d+) passed, (\d+) failed/.exec(unit.stdout);
  check(`unit checks pass (${m ? m[1] : "?"})`, unit.status === 0 && m && m[2] === "0", unit.stdout.split("\n").filter((l) => l.includes("✗")));

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
