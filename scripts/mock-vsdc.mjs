#!/usr/bin/env node
/**
 * Test stand-ins for two outside services, on one port:
 *  - an RRA VSDC (EBM): POST /initializer/selectInitInfo and /trnsSales/saveSales.
 *    It checks the sale is well formed (band totals add up to the total) and
 *    signs it. It refuses everything while "down" (POST /_down, /_up).
 *  - the exchange-rate feed: GET /v6/latest/<BASE> (open.er-api.com format).
 * GET /_last returns the last sale it received.
 *   node scripts/mock-vsdc.mjs 4020
 * Start the app with FX_FEED_URL=http://127.0.0.1:4020/v6/latest
 */
import http from "node:http";

const port = Number(process.argv[2] ?? 4020);
let down = false;
let last = null;
let total = 0;
// 1 USD = 1450 RWF, 1 EUR = 1580 RWF … expressed as "1 BASE = x foreign" like the real feed.
const PER_USD = { USD: 1, RWF: 1450, EUR: 0.9177, GBP: 0.7838, KES: 129.2, UGX: 3712, TZS: 2690 };

const send = (res, code, body) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

http
  .createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const url = new URL(req.url, "http://x");
      if (req.method === "GET" && url.pathname.startsWith("/v6/latest/")) {
        const base = url.pathname.split("/").pop();
        if (!PER_USD[base]) return send(res, 200, { result: "error", "error-type": "unsupported-code" });
        const rates = Object.fromEntries(Object.entries(PER_USD).map(([c, v]) => [c, v / PER_USD[base]]));
        return send(res, 200, { result: "success", base_code: base, rates });
      }
      if (url.pathname === "/_last") return send(res, 200, last ?? {});
      if (url.pathname === "/_down") { down = true; return send(res, 200, { ok: true }); }
      if (url.pathname === "/_up") { down = false; return send(res, 200, { ok: true }); }
      if (down) return send(res, 503, { resultCd: "999", resultMsg: "VSDC offline" });
      let body;
      try {
        body = JSON.parse(raw || "{}");
      } catch {
        return send(res, 200, { resultCd: "899", resultMsg: "Not JSON" });
      }
      if (url.pathname === "/initializer/selectInitInfo") {
        if (!/^\d{9}$/.test(String(body.tin)) || !body.dvcSrlNo) return send(res, 200, { resultCd: "891", resultMsg: "Unknown device" });
        return send(res, 200, { resultCd: "000", resultMsg: "It is succeeded", data: { info: { tin: body.tin, bhfId: body.bhfId } } });
      }
      if (url.pathname === "/trnsSales/saveSales") {
        last = body;
        const need = ["tin", "bhfId", "invcNo", "rcptTyCd", "pmtTyCd", "totAmt", "itemList"];
        const missing = need.filter((k) => body[k] === undefined || body[k] === null);
        if (missing.length) return send(res, 200, { resultCd: "881", resultMsg: `Missing ${missing.join(",")}` });
        const bands = ["A", "B", "C", "D"].reduce((s, b) => s + Number(body[`taxblAmt${b}`] ?? 0), 0);
        if (Math.abs(bands - body.totAmt) > 0.011) return send(res, 200, { resultCd: "882", resultMsg: `Bands ${bands} != total ${body.totAmt}` });
        total++;
        return send(res, 200, {
          resultCd: "000",
          resultMsg: "It is succeeded",
          data: {
            rcptNo: Number(body.invcNo),
            totRcptNo: total,
            intrlData: `INTRL${String(body.invcNo).padStart(6, "0")}ABCDEFGHIJ`,
            rcptSign: `SIGN${String(total).padStart(4, "0")}XYZ`,
            vsdcRcptPbctDate: "20261216143000",
            sdcId: "SDC010000001",
            mrcNo: "WIS00000001",
          },
        });
      }
      send(res, 404, { resultCd: "404", resultMsg: "Not found" });
    });
  })
  .listen(port, "127.0.0.1", () => console.log(`mock VSDC + FX on ${port}`));
