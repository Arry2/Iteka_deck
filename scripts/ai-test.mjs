#!/usr/bin/env node
/**
 * 2.15 AI features: plan gate, allowance, role-scoped assistant lookups,
 * tenant isolation, receipt checks, the description writer and the website
 * chat helper. Uses the fake AI (no key, no network). Run against a server
 * started with AI_FAKE=1 SEED_DEMO_DATA=true REQUIRE_2FA=off on a FRESH database:
 *   BASE_URL=http://localhost:3000 node scripts/ai-test.mjs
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
    console.log(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
  }
};
let ipN = 1;
class Client {
  constructor(ip) {
    this.cookies = new Map();
    this.ip = ip ?? `10.70.${Math.floor(ipN / 250)}.${(ipN++ % 250) + 1}`;
  }
  async req(method, path, body) {
    const headers = { "x-forwarded-for": this.ip };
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
    return { status: res.status, json, text };
  }
  get(p) { return this.req("GET", p); }
  post(p, b) { return this.req("POST", p, b ?? {}); }
  patch(p, b) { return this.req("PATCH", p, b ?? {}); }
  async login(email) {
    const r = await this.post("/api/auth/login", { email, password: PASSWORD });
    if (r.status !== 200) throw new Error(`login ${email}: ${r.status} ${r.text}`);
    return this;
  }
}
const ask = (client, text) => client.post("/api/ai/assistant", { messages: [{ role: "user", text }] });
const chat = (slug, text, client = new Client()) => client.post(`/api/shop/${slug}/assistant`, { messages: [{ role: "user", text }] });

async function main() {
  console.log(`AI features test → ${BASE}\n`);
  const dana = await new Client().login("dana@saledeck.io"); // Northwind, Business, owner
  const ravi = await new Client().login("ravi@saledeck.io"); // Northwind staff
  const lena = await new Client().login("lena@saledeck.io"); // Kigali Electronics, Starter
  const moses = await new Client().login("moses@saledeck.io"); // Iteka Logistics, Business
  const eric = await new Client().login("eric@saledeck.io"); // Iteka dispatcher

  console.log("Plan gate and allowance");
  let r = await lena.get("/api/ai/status");
  check("status: Starter company doesn't include AI", r.status === 200 && r.json.enabled === true && r.json.included === false, r.json);
  r = await ask(lena, "How much did we sell today?");
  check("Starter company is asked to upgrade (402)", r.status === 402 && r.json.code === "plan_upgrade", r.json);
  r = await lena.post("/api/ai/write", { kind: "product", name: "Phone" });
  check("Starter company can't use the writer either", r.status === 402, r.json);
  r = await dana.get("/api/ai/status");
  const before = r.json?.allowance?.used;
  check("Business company: included, 3,000 a month", r.status === 200 && r.json.included === true && r.json.allowance?.limit === 3000, r.json);
  r = await dana.post("/api/ai/assistant", { messages: [] });
  check("empty question is refused (422)", r.status === 422, r.json);
  r = await dana.post("/api/ai/assistant", { messages: [{ role: "assistant", text: "hi" }] });
  check("a chat that doesn't end with a question is refused", r.status === 422, r.json);
  r = await new Client().post("/api/ai/assistant", { messages: [{ role: "user", text: "hi" }] });
  check("signed out → 401", r.status === 401, r.json);

  console.log("\nBusiness assistant: real lookups, own company only");
  r = await ask(dana, "Which products are running low?");
  check("assistant answers with the stock lookup", r.status === 200 && r.json.toolsUsed?.includes("stock_status") && /low_stock/.test(r.json.answer), r.json);
  check("allowance goes down by one per question", r.json?.allowance?.used === before + 1, { before, after: r.json?.allowance });
  r = await dana.get("/api/ai/status");
  check("one AI use logged", r.json?.allowance?.used === before + 1, r.json);

  const danaProducts = (await dana.get("/api/products")).json.products.map((p) => p.name);
  const lenaProducts = (await lena.get("/api/products")).json.products.map((p) => p.name).filter((n) => !danaProducts.includes(n));
  r = await ask(dana, "What products do we have?");
  check("product lookup lists this company's products", r.status === 200 && r.json.toolsUsed?.includes("find_products") && danaProducts.some((n) => r.json.answer.includes(n.slice(0, 20))), r.json);
  check("…and nothing from another company", lenaProducts.length === 0 || !lenaProducts.some((n) => r.json.answer.includes(n)), { lenaProducts });
  check("owners see cost prices", /"cost"/.test(r.json?.answer ?? ""), r.json?.answer?.slice(0, 200));
  r = await ask(ravi, "What products do we have?");
  check("staff don't see cost prices", r.status === 200 && !/"cost"/.test(r.json.answer), r.json?.answer?.slice(0, 200));
  r = await ask(dana, "What were our best sellers?");
  check("owner gets profit on best sellers", r.status === 200 && r.json.toolsUsed?.includes("top_products") && /profit/.test(r.json.answer), r.json);
  r = await ask(ravi, "What were our best sellers?");
  check("staff get best sellers without profit", r.status === 200 && r.json.toolsUsed?.includes("top_products") && !/profit/.test(r.json.answer), r.json);
  r = await ask(dana, "Who still owes us money?");
  check("unpaid balances lookup works", r.status === 200 && r.json.toolsUsed?.includes("unpaid_balances"), r.json);
  r = await ask(dana, "Which vehicles are available?");
  check("a sales company has no fleet lookups", r.status === 200 && !r.json.toolsUsed?.includes("fleet_status"), r.json);

  r = await ask(eric, "Which vehicles are available right now?");
  check("dispatcher gets the fleet lookup", r.status === 200 && r.json.toolsUsed?.includes("fleet_status") && /Prado|vehicle/.test(r.json.answer), r.json);
  r = await ask(eric, "Who owes us money?");
  check("dispatcher gets no sales/balance lookups", r.status === 200 && !r.json.toolsUsed?.includes("unpaid_balances"), r.json);
  r = await ask(moses, "Which vehicles are available?");
  check("Iteka owner sees Iteka's fleet, not Northwind's", r.status === 200 && r.json.toolsUsed?.includes("fleet_status") && !danaProducts.some((n) => r.json.answer.includes(n)), r.json);

  console.log("\nDescription writer");
  r = await dana.post("/api/ai/write", { kind: "product", name: "Braided Lightning Cable 2m", details: "Accessories", language: "rw" });
  check("writes a product description", r.status === 200 && /Braided Lightning Cable/.test(r.json.text), r.json);
  r = await dana.post("/api/ai/write", { kind: "product", name: "" });
  check("needs a name", r.status === 422, r.json);
  r = await eric.post("/api/ai/write", { kind: "product", name: "X" });
  check("dispatcher can't write product descriptions", r.status === 403, r.json);
  const iteka = (await moses.get("/api/vehicles")).json.vehicles;
  const prado = iteka.find((v) => v.name === "Land Cruiser Prado") ?? iteka[0];
  r = await dana.post("/api/ai/write", { kind: "product", id: prado.id, name: "Probe" });
  check("another company's item id is ignored, not read", r.status === 200 || r.status === 403, r.json);
  r = await moses.post("/api/ai/write", { kind: "vehicle", id: prado.id, name: prado.name, details: "SUV, 7 seats" });
  check("writes a vehicle description", r.status === 200 && r.json.text.includes(prado.name), r.json);
  const desc = `Test description ${Date.now()}`;
  r = await moses.patch(`/api/vehicles/${prado.id}`, { ...prado, dailyRate: (prado.dailyRateCents / 100).toFixed(2), driverDaily: (prado.driverDailyCents / 100).toFixed(2), deposit: (prado.depositCents / 100).toFixed(2), description: desc });
  check("vehicle description saves", r.status === 200 && r.json.vehicle?.description === desc, r.json);
  r = await new Client().get("/shop/iteka-logistics");
  check("vehicle description shows on the booking website", r.status === 200 && r.text.includes(desc), r.status);

  console.log("\nReceipt checks");
  const cable = (await dana.get("/api/products")).json.products.find((p) => p.name === "Braided Lightning Cable 2m");
  const buyer = new Client();
  r = await buyer.post("/api/shop/northwind/order", { name: "AI Buyer", phone: "+250785111222", email: "ai.buyer@example.com", fulfilment: "pickup", payment: "momo", items: [{ productId: cable.id, quantity: 2 }] });
  const order = r.json;
  check("order placed", r.status === 201 && order.proofToken, r.json);
  const amt = (order.totalCents / 100).toFixed(2);
  r = await buyer.post("/api/shop/northwind/payment-proof", { kind: "order", reference: order.reference, token: order.proofToken, amount: amt, method: "mobile_money", transactionRef: "MPAI0001", message: `You have sent USD ${amt} to NORTHWIND. Transaction ID: MPAI0001` });
  check("proof sent", r.status === 201 || r.status === 200, r.json);
  const proofs = (await dana.get("/api/payment-proofs")).json.proofs;
  const proof = proofs.find((p) => p.reference === "MPAI0001");
  r = await dana.post(`/api/ai/proof/${proof.id}`, {});
  check("AI reads the receipt", r.status === 200 && r.json.cached === false && Array.isArray(r.json.check.checks), r.json);
  check("amount and transaction ID match", r.json?.check?.checks?.find((c) => c.label === "Amount")?.ok === true && r.json?.check?.checks?.find((c) => c.label === "Transaction ID")?.ok === true, r.json?.check);
  check("not used before", r.json?.check?.checks?.find((c) => c.label === "Used before")?.ok === true, r.json?.check);
  const usedBefore = (await dana.get("/api/ai/status")).json.allowance.used;
  r = await dana.post(`/api/ai/proof/${proof.id}`, {});
  const usedAfter = (await dana.get("/api/ai/status")).json.allowance.used;
  check("second look is the saved reading, free", r.status === 200 && r.json.cached === true && usedAfter === usedBefore, { cached: r.json?.cached, usedBefore, usedAfter });
  r = await moses.post(`/api/ai/proof/${proof.id}`, {});
  check("another company can't read this proof (404)", r.status === 404, r.json);
  r = await lena.post(`/api/ai/proof/${proof.id}`, {});
  check("…nor a Starter company", r.status === 404, r.json);

  // Same transaction ID again on another order → flagged.
  r = await buyer.post("/api/shop/northwind/order", { name: "AI Buyer", phone: "+250785111222", email: "ai.buyer@example.com", fulfilment: "pickup", payment: "momo", items: [{ productId: cable.id, quantity: 1 }] });
  const order2 = r.json;
  const amt2 = (order2.totalCents / 100).toFixed(2);
  await buyer.post("/api/shop/northwind/payment-proof", { kind: "order", reference: order2.reference, token: order2.proofToken, amount: amt2, method: "mobile_money", transactionRef: "MPAI0001", message: `You have sent USD ${amt2} to NORTHWIND. Transaction ID: MPAI0001` });
  const proof2 = (await dana.get("/api/payment-proofs")).json.proofs.find((p) => p.reference === "MPAI0001" && p.id !== proof.id);
  r = await dana.post(`/api/ai/proof/${proof2.id}`, {});
  check("a reused transaction ID is flagged", r.status === 200 && r.json.check.verdict === "does_not_match" && r.json.check.checks.find((c) => c.label === "Used before")?.ok === false, r.json?.check);
  // Wrong amount → flagged.
  r = await buyer.post("/api/shop/northwind/order", { name: "AI Buyer", phone: "+250785111222", email: "ai.buyer@example.com", fulfilment: "pickup", payment: "momo", items: [{ productId: cable.id, quantity: 1 }] });
  const order3 = r.json;
  await buyer.post("/api/shop/northwind/payment-proof", { kind: "order", reference: order3.reference, token: order3.proofToken, amount: (order3.totalCents / 100).toFixed(2), method: "mobile_money", transactionRef: "MPAI0003", message: "You have sent USD 1.00 to NORTHWIND. Transaction ID: MPAI0003" });
  const proof3 = (await dana.get("/api/payment-proofs")).json.proofs.find((p) => p.reference === "MPAI0003");
  r = await dana.post(`/api/ai/proof/${proof3.id}`, {});
  check("a receipt for a different amount is flagged", r.status === 200 && r.json.check.verdict === "does_not_match" && r.json.check.checks.find((c) => c.label === "Amount")?.ok === false, r.json?.check);
  r = await dana.get("/api/payment-proofs?status=all");
  check("the reading is saved with the proof", Boolean(r.json.proofs.find((p) => p.id === proof.id)?.aiCheck), null);

  console.log("\nWebsite chat helper");
  r = await chat("northwind", "What products do you have?");
  check("website helper answers from the public catalogue", r.status === 200 && /found/.test(r.json.answer), r.json);
  check("…without cost prices", !/cost/i.test(r.json?.answer ?? ""), r.json?.answer?.slice(0, 200));
  r = await chat("iteka-logistics", "Which cars are available?");
  check("booking-site helper lists vehicles", r.status === 200 && /vehicles/.test(r.json.answer) && !/customer/i.test(r.json.answer), r.json);
  r = await chat("northwind", `track my order ${order.reference.toLowerCase()} phone +250700000000`);
  check("order tracking with the wrong phone finds nothing", r.status === 200 && /No order or booking matches/.test(r.json.answer), r.json);
  r = await chat("northwind", `track my order ${order.reference.toLowerCase()} phone +250785111222`);
  check("order tracking with the right phone shows the status", r.status === 200 && r.json.answer.includes(order.reference) && /status/.test(r.json.answer), r.json);
  r = await chat("kigali-electronics", "hello");
  check("no helper for a company without the website / plan", r.status === 404, r.json);
  r = await new Client().post("/api/shop/northwind/assistant", { messages: [] });
  check("empty website question refused", r.status === 422, r.json);

  r = await ravi.patch("/api/ai/settings", { storefrontHelper: false });
  check("staff can't switch the website helper", r.status === 403, r.json);
  r = await dana.patch("/api/ai/settings", { storefrontHelper: false });
  check("owner switches the website helper off", r.status === 200 && r.json.storefrontHelper === false, r.json);
  r = await chat("northwind", "hello");
  check("helper is gone when off", r.status === 404, r.json);
  r = await new Client().get("/shop/northwind");
  check("chat button not on the page when off", r.status === 200 && !r.text.includes("Ask us"), null);
  await dana.patch("/api/ai/settings", { storefrontHelper: true });
  r = await new Client().get("/shop/northwind");
  check("chat button back when on", r.status === 200 && r.text.includes("aiHelper\\\":true") || r.text.includes('"aiHelper":true'), null);
  const usage = (await dana.get("/api/ai/status")).json.allowance.used;
  check("website answers count towards the company's allowance", usage > usedAfter, { usage, usedAfter });

  console.log("\nPlatform owner");
  const owner = await new Client().login("owner@saledeck.io");
  r = await owner.get("/dashboard/admin");
  check("admin console shows AI usage", r.status === 200 && r.text.includes("Answers this month"), r.status);
  r = await dana.get("/dashboard/assistant");
  check("assistant page loads", r.status === 200 && r.text.includes("AI assistant"), r.status);
  r = await lena.get("/dashboard/assistant");
  check("Starter sees the upgrade card", r.status === 200 && r.text.includes("AI comes with Pro and Business"), r.status);

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    for (const f of failures) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
