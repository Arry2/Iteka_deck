#!/usr/bin/env node
/**
 * A stand-in for Groq's chat API, for tests (scripts/ai-test.mjs in Groq mode).
 * Checks that requests are well formed (tool messages answer earlier tool
 * calls, images are data URLs, forced answers use tool_choice) and answers
 * like the built-in fake AI: picks a lookup by keyword, then echoes its result.
 *   node scripts/mock-groq.mjs 4010
 * Start the app with GROQ_API_KEY=test GROQ_BASE_URL=http://127.0.0.1:4010
 */
import http from "node:http";

const port = Number(process.argv[2] ?? 4010);
let n = 0;
const bad = (res, msg) => {
  res.writeHead(400, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: { message: `mock: ${msg}` } }));
};

http
  .createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (req.headers.authorization !== "Bearer test") return bad(res, "missing key");
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return bad(res, "not JSON");
      }
      const msgs = body.messages ?? [];
      if (msgs[0]?.role !== "system") return bad(res, "first message must be system");
      const callIds = new Set();
      for (const m of msgs) {
        if (m.role === "assistant") for (const c of m.tool_calls ?? []) callIds.add(c.id);
        if (m.role === "tool" && !callIds.has(m.tool_call_id)) return bad(res, "tool result without a matching tool call");
        if (Array.isArray(m.content))
          for (const p of m.content) if (p.type === "image_url" && !/^data:image\/(png|jpeg|webp|gif);base64,/.test(p.image_url?.url ?? "")) return bad(res, "image must be a data URL");
      }
      if (body.reasoning_effort !== undefined && body.reasoning_effort !== "none") return bad(res, "unexpected reasoning_effort");
      const tools = (body.tools ?? []).map((t) => t.function.name);
      const reply = (message, finish = "stop") => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: `mock_${++n}`, choices: [{ index: 0, message, finish_reason: finish }], usage: { prompt_tokens: 20, completion_tokens: 7 } }));
      };
      const call = (name, args) => reply({ role: "assistant", content: null, tool_calls: [{ id: `call_${++n}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] }, "tool_calls");
      const text = (m) => (typeof m.content === "string" ? m.content : (m.content ?? []).map((p) => (p.type === "text" ? p.text : "")).join(" "));
      const all = msgs.filter((m) => m.role === "user").map(text).join(" ");

      if (body.tool_choice === "required" && tools.length === 1) {
        const name = tools[0];
        if (name === "receipt_reading") {
          const amount = all.match(/(?:RWF|FRW|USD|\$)\s?([\d,]+(?:\.\d+)?)/i)?.[1]?.replace(/,/g, "");
          const id = all.match(/(?:transaction id|ref(?:erence)?)[:\s]+([A-Z0-9]{6,})/i)?.[1];
          return call(name, { readable: Boolean(amount || id), amount: amount ? Number(amount) : null, transaction_id: id ?? null, recipient_matches: "unknown", looks_edited: false, notes: "Mock Groq reading." });
        }
        if (name === "description") return call(name, { description: `${all.match(/Name:\s*([^\n]+)/)?.[1]?.trim() ?? "Item"}: described by mock Groq.` });
        return call(name, {});
      }
      const last = msgs[msgs.length - 1];
      if (last.role === "tool") {
        const out = msgs.filter((m) => m.role === "tool").slice(-3).map((m) => m.content).join(" ").slice(0, 600);
        return reply({ role: "assistant", content: `<think>hidden</think>Here is what I found: ${out}` });
      }
      const q = text(last).toLowerCase();
      const rules = [
        [/low stock|running (?:out|low)|restock/, "stock_status", { filter: "low" }],
        [/owe|unpaid|balance|debt/, "unpaid_balances", {}],
        [/best|top|most sold/, "top_products", { period: "this_month" }],
        [/vehicle|car|fleet|hire|available/, tools.includes("fleet_status") ? "fleet_status" : "list_vehicles", {}],
        [/track|order status|my order/, "track_order", { reference: q.match(/\b(?:so|inv|bk|ord|web)-[\w-]+/i)?.[0] ?? "", phone: q.match(/\+?\d{9,}/)?.[0] ?? "" }],
        [/product|price|sell|stock|have/, tools.includes("search_products") ? "search_products" : "find_products", { query: "" }],
        [/sale|revenue|sold|money|today|week|month/, "sales_summary", { period: "this_month" }],
      ];
      for (const [re, name, args] of rules) if (re.test(q) && tools.includes(name)) return call(name, args);
      return reply({ role: "assistant", content: "Hello! (mock Groq)" });
    });
  })
  .listen(port, "127.0.0.1", () => console.log(`mock groq on ${port}`));
