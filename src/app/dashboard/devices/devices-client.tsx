"use client";

import { useEffect, useState } from "react";
import { formatMoney } from "@/lib/format";
import { DEFAULT_DEVICES, connectPrinter, connectScale, loadDevices, readScale, saveDevices, sendToPrinter, support, type DeviceSettings, type Transport } from "@/lib/devices/connect";
import { EscPos, receiptBytes } from "@/lib/devices/escpos";
import { btn } from "@/components/styles";
import { Card, SectionHeader, useToast } from "@/components/ui";
import { ScanBox } from "@/components/scan-box";

const TRANSPORTS: Array<{ id: Transport; label: string; hint: string }> = [
  { id: "browser", label: "Print dialog", hint: "Any printer with a driver (Windows, Mac, Android print service)" },
  { id: "bluetooth", label: "Bluetooth", hint: "Small mobile printers (58/80 mm) — Chrome on Android or a computer" },
  { id: "usb", label: "USB", hint: "USB receipt printers — Chrome/Edge on a computer" },
  { id: "serial", label: "Serial / USB-serial", hint: "RS-232 or USB-serial printers — Chrome/Edge on a computer" },
];

export function DevicesClient({ currency, company }: { currency: string; company: { name: string; address: string | null; phone: string | null; tin: string | null } }) {
  const toast = useToast();
  const [cfg, setCfg] = useState<DeviceSettings>(DEFAULT_DEVICES);
  const [can, setCan] = useState({ bluetooth: false, usb: false, serial: false, camera: false });
  const [scanned, setScanned] = useState<string[]>([]);
  const [weight, setWeight] = useState<number | null>(null);
  useEffect(() => {
    // Device settings live in this browser only; read them after the page loads.
    const t = setTimeout(() => {
      setCfg(loadDevices());
      setCan(support());
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const update = (next: DeviceSettings) => {
    setCfg(next);
    saveDevices(next);
  };
  const fail = (title: string, e: unknown) => toast.push({ title, description: e instanceof Error ? e.message : undefined, tone: "error" });

  async function connect() {
    if (cfg.printer.transport === "browser") return;
    try {
      const name = await connectPrinter(cfg.printer.transport, cfg.printer.baudRate);
      update({ ...cfg, printer: { ...cfg.printer, name } });
      toast.push({ title: `Connected: ${name}`, tone: "success" });
    } catch (e) {
      fail("Couldn't connect the printer", e);
    }
  }
  async function testPrint() {
    const money = (c: number) => formatMoney(c, currency);
    if (cfg.printer.transport === "browser") {
      window.open(`/devices-test?w=${cfg.printer.width}`, "_blank", "noopener");
      return;
    }
    try {
      await sendToPrinter(
        cfg.printer,
        receiptBytes(
          {
            company,
            title: "TEST RECEIPT",
            reference: "TEST-0001",
            date: new Date().toLocaleString(),
            lines: [
              { name: "Test item with a long name that wraps onto the next line", quantity: 2, unitCents: 150000 },
              { name: "Sugar (weighed)", quantity: 1250, unit: "g", unitCents: 150 },
            ],
            subtotalCents: 487500,
            discountCents: 0,
            taxCents: 0,
            totalCents: 487500,
            payment: "Cash",
            footer: "If you can read this, the printer works.",
            qrUrl: "https://iteka-deck.vercel.app",
            money,
          },
          { width: cfg.printer.width },
        ),
      );
      toast.push({ title: "Test receipt sent", tone: "success" });
    } catch (e) {
      fail("Couldn't print", e);
    }
  }
  async function openDrawer() {
    try {
      await sendToPrinter(cfg.printer, new EscPos().init().drawerKick().build());
      toast.push({ title: "Drawer opened", tone: "success" });
    } catch (e) {
      fail("Couldn't open the drawer", e);
    }
  }
  async function scaleConnect() {
    try {
      const name = await connectScale(cfg.scale.baudRate);
      update({ ...cfg, scale: { ...cfg.scale, name } });
      toast.push({ title: "Scale connected", tone: "success" });
    } catch (e) {
      fail("Couldn't connect the scale", e);
    }
  }
  async function scaleRead() {
    try {
      setWeight(await readScale(cfg.scale.baudRate));
    } catch (e) {
      fail("Couldn't read the scale", e);
    }
  }

  const direct = cfg.printer.transport !== "browser";
  const available = (t: Transport) => t === "browser" || can[t as "bluetooth" | "usb" | "serial"];

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Devices</h1>
        <p className="mt-1 text-sm text-slate-500">Receipt printer, cash drawer, barcode scanner and scale for <strong>this</strong> phone or computer. Each till sets up its own.</p>
      </header>

      <Card>
        <SectionHeader title="Receipt printer" description="Print receipts straight to a thermal printer, without the print dialog." />
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {TRANSPORTS.map((t) => (
            <button
              key={t.id}
              type="button"
              disabled={!available(t.id)}
              onClick={() => update({ ...cfg, printer: { ...cfg.printer, transport: t.id, name: t.id === cfg.printer.transport ? cfg.printer.name : null } })}
              className={`rounded-xl border-2 px-4 py-3 text-left transition disabled:opacity-40 ${cfg.printer.transport === t.id ? "border-indigo-500 bg-indigo-50/60" : "border-slate-200 hover:border-slate-300"}`}
            >
              <span className="block text-sm font-semibold text-slate-900">{t.label}</span>
              <span className="block text-xs text-slate-500">{available(t.id) ? t.hint : "Not available in this browser"}</span>
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="text-sm text-slate-600">Paper</span>
          {([58, 80] as const).map((w) => (
            <button key={w} type="button" onClick={() => update({ ...cfg, printer: { ...cfg.printer, width: w } })} className={`rounded-lg px-3 py-1.5 text-sm font-semibold ring-1 ring-inset ${cfg.printer.width === w ? "bg-slate-900 text-white ring-slate-900" : "text-slate-700 ring-slate-200"}`}>
              {w} mm
            </button>
          ))}
          {cfg.printer.transport === "serial" ? (
            <label className="ml-2 flex items-center gap-2 text-sm text-slate-600">
              Speed
              <select className="rounded-md border border-slate-200 px-2 py-1" value={cfg.printer.baudRate} onChange={(e) => update({ ...cfg, printer: { ...cfg.printer, baudRate: Number(e.target.value) } })}>
                {[9600, 19200, 38400, 115200].map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {direct ? (
            <button type="button" className={btn.primary} onClick={() => void connect()}>
              {cfg.printer.name ? `Reconnect (${cfg.printer.name})` : "Connect printer"}
            </button>
          ) : null}
          <button type="button" className={btn.outline} onClick={() => void testPrint()}>
            Print a test receipt
          </button>
        </div>
        <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={cfg.printer.autoPrint} disabled={!direct} onChange={(e) => update({ ...cfg, printer: { ...cfg.printer, autoPrint: e.target.checked } })} />
          Print the receipt automatically after each sale {direct ? "" : "(needs a direct printer)"}
        </label>
      </Card>

      <Card>
        <SectionHeader title="Cash drawer" description="A drawer plugged into the receipt printer (RJ11 cable) opens when the printer tells it to." />
        <label className="mt-4 flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={cfg.drawer.onCash} disabled={!direct} onChange={(e) => update({ ...cfg, drawer: { onCash: e.target.checked } })} />
          Open the drawer after each cash sale {direct ? "" : "(needs a direct printer)"}
        </label>
        <button type="button" className={`${btn.outline} mt-3`} disabled={!direct} onClick={() => void openDrawer()}>
          Open the drawer now
        </button>
      </Card>

      <Card>
        <SectionHeader title="Barcode scanner" description="USB and Bluetooth scanners work like a keyboard: no setup. Scan here to test it, then scan in New sale." />
        <div className="mt-4 max-w-md">
          <ScanBox onCode={(code) => setScanned((s) => [code, ...s].slice(0, 5))} placeholder="Scan something to test" />
        </div>
        {scanned.length ? (
          <ul className="mt-3 space-y-1 font-mono text-sm text-slate-700">
            {scanned.map((c, i) => (
              <li key={i}>✓ {c}</li>
            ))}
          </ul>
        ) : null}
        <p className="mt-3 text-xs text-slate-500">
          {can.camera ? "📷 This device can also scan with its camera." : "This browser can't scan with the camera; use a scanner, or Chrome on Android."} Set a product&apos;s barcode in Products by scanning it into the Barcode box.
        </p>
      </Card>

      <Card>
        <SectionHeader title="Weighing scale" description="For things sold by weight. Give the product the unit “g” and its price per gram; the scale fills in the grams. Scales that print barcode labels (starting with 2) work with the scanner." />
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button type="button" className={btn.primary} disabled={!can.serial} onClick={() => void scaleConnect()}>
            {cfg.scale.name ? "Reconnect scale" : "Connect scale"}
          </button>
          <button type="button" className={btn.outline} disabled={!can.serial} onClick={() => void scaleRead()}>
            Read weight
          </button>
          {weight !== null ? <span className="text-lg font-semibold tabular-nums text-slate-900">{weight.toLocaleString()} g</span> : null}
          {!can.serial ? <span className="text-xs text-slate-500">Needs Chrome or Edge on a computer (USB/serial).</span> : null}
        </div>
      </Card>

      <Card>
        <SectionHeader title="Card machine" description="Card machines from banks don't connect to apps directly. Take the payment on the machine, then type its approval code in the sale (Payment method → Card) so you can match them later." />
      </Card>
    </div>
  );
}
