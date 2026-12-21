/**
 * 2.23 unit checks (no server, no hardware): the exact bytes sent to ESC/POS
 * printers and cash drawers, barcode matching (incl. scale labels) and scale readings.
 *   npx tsx scripts/devices-unit.test.ts
 */
import { EscPos, receiptBytes, toPrinterText } from "../src/lib/devices/escpos";
import { ean13Valid, matchScan } from "../src/lib/devices/barcode";

let passed = 0;
const failures: string[] = [];
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (ok) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failures.push(name);
    console.log(`  ✗ ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 200)}` : ""}`);
  }
};
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
const has = (hay: Uint8Array, needle: number[]) => hex(hay).includes(needle.map((x) => x.toString(16).padStart(2, "0")).join(" "));
const ascii = (b: Uint8Array) => String.fromCharCode(...b);

// parseWeight lives in a client-only module; copy its regex logic contract by importing the source text.
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/lib/devices/connect.ts", import.meta.url), "utf8");
const fnSrc = src.slice(src.indexOf("export function parseWeight"), src.indexOf("/** Reads the weight now"));
const parseWeight = new Function(`${fnSrc.replace("export function parseWeight(text: string): number | null", "return function parseWeight(text)")}`)() as (t: string) => number | null;

console.log("ESC/POS commands");
check("init = ESC @", hex(new EscPos().init().build()) === "1b 40");
check("cash drawer kick = ESC p 0 25 250 then ESC p 1 25 250", hex(new EscPos().drawerKick().build()) === "1b 70 00 19 fa 1b 70 01 19 fa");
check("partial cut = GS V 66 0", hex(new EscPos().cut().build()) === "1d 56 42 00");
check("bold on/off", hex(new EscPos().bold(true).bold(false).build()) === "1b 45 01 1b 45 00");
check("center align", hex(new EscPos().align("center").build()) === "1b 61 01");
check("accents and dashes become plain ASCII", toPrinterText("Café — “Murakoze” …") === 'Cafe - "Murakoze" ...');
const pair = ascii(new EscPos(32).pair("Subtotal", "RF 1,500").build());
check("left/right line is exactly 32 wide on 58 mm", pair === "Subtotal" + " ".repeat(32 - 8 - 8) + "RF 1,500\n", pair);
const wrapped = ascii(new EscPos(32).wrap("Heavy-duty galvanised steel roofing sheet 3 m gauge 28").build()).split("\n").filter(Boolean);
check("long names wrap within the paper width", wrapped.every((l) => l.length <= 32) && wrapped.length === 2, wrapped);
check("QR code uses GS ( k model 2", has(new EscPos().qr("https://x.rw").build(), [0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]));

const money = (c: number) => `RF ${(c / 100).toLocaleString("en-US")}`;
const receipt = receiptBytes(
  {
    company: { name: "Ubumwe Hardware", phone: "0788 123 456", tin: "100200300" },
    reference: "INV-1204",
    date: "21/12/2026 10:00",
    customer: "Amani",
    lines: [{ name: "Cement 50kg", quantity: 2, unitCents: 1200000 }, { name: "Sugar", quantity: 1250, unit: "g", unitCents: 150 }],
    subtotalCents: 2587500,
    discountCents: 0,
    taxCents: 0,
    totalCents: 2587500,
    payment: "Cash",
    money,
  },
  { width: 80, drawer: true },
);
const text = ascii(receipt);
check("receipt opens the drawer first when asked", hex(receipt).startsWith("1b 40 1b 70 00 19 fa"), hex(receipt).slice(0, 40));
check("receipt has the shop, TIN, sale number and total", text.includes("Ubumwe Hardware") && text.includes("TIN: 100200300") && text.includes("INV-1204") && text.includes("RF 25,875"), null);
check("weighed line shows grams", text.includes("1250 g x RF 1.5"), null);
check("receipt ends with feed and cut", hex(receipt).endsWith("1b 64 04 1d 56 42 00"), hex(receipt).slice(-30));
const noDrawer = receiptBytes({ company: { name: "X" }, reference: "R", date: "d", lines: [], subtotalCents: 0, discountCents: 0, taxCents: 0, totalCents: 0, payment: "Card", money }, { width: 58 });
check("no drawer kick unless asked", !has(noDrawer, [0x1b, 0x70]), null);
const visible = (line: string) => line.replace(/\x1b@|\x1b[aEd][\s\S]|\x1d![\s\S]|\x1dVB[\s\S]/g, "");
const doubleSize = (line: string) => line.includes("\x1d!\x11");
const lines58 = ascii(noDrawer).split("\n");
check(
  "58 mm lines fit 32 characters (16 for big text)",
  lines58.every((l) => visible(l).length <= (doubleSize(l) ? 16 : 32)),
  lines58.map((l) => visible(l).length),
);

console.log("\nBarcodes");
const products = [
  { id: 1, sku: "CEM-50", barcode: "6001234567890", name: "Cement" },
  { id: 2, sku: "SUG-LOOSE", barcode: "2012345", name: "Sugar (weighed)" },
  { id: 3, sku: "NAILS-4", barcode: null, name: "Nails" },
];
check("EAN-13 check digit: valid", ean13Valid("4006381333931"));
check("EAN-13 check digit: wrong", !ean13Valid("4006381333932"));
check("exact barcode match", matchScan("6001234567890", products)?.product.id === 1);
check("spaces from the scanner are ignored", matchScan(" 6001234567890\n", products)?.product.id === 1);
check("SKU typed instead (any case)", matchScan("nails-4", products)?.product.id === 3);
// Scale label: 2 012345 01250 C → 1,250 g of item 2012345
const body = "201234501250";
const digits = body.split("").map(Number);
const cd = (10 - (digits.reduce((s, d, i) => s + d * (i % 2 ? 3 : 1), 0) % 10)) % 10;
const label = body + cd;
const w = matchScan(label, products);
check("scale label → product + 1,250 g", w?.product.id === 2 && w.quantity === 1250 && w.weighed === true, w);
check("scale label with a bad check digit is refused", matchScan(body + ((cd + 1) % 10), products) === null);
check("unknown code → no match", matchScan("999", products) === null);

console.log("\nScale readings");
for (const [input, grams] of [
  ["ST,GS,+  1.234kg\r\n", 1234],
  ["W:  0.850 kg\r\n", 850],
  ["  1250 g\r\n", 1250],
  ["US,GS,+  0,500kg\r\n", 500],
  ["ST,GS,+  0.000kg\r\n", null],
  ["garbage", null],
] as const) {
  check(`"${input.trim()}" → ${grams ?? "no weight"}`, parseWeight(input) === grams, parseWeight(input));
}

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exitCode = 1;
