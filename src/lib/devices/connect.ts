"use client";
/**
 * Talking to printers, cash drawers and scales straight from the browser.
 * Bluetooth (Web Bluetooth), USB (WebUSB) and USB-serial / RS-232 (Web Serial) work in
 * Chrome and Edge on Android, Windows, Mac and Linux. Safari and Firefox don't support
 * them: there, print through the normal print dialog instead.
 * Settings are kept on this device only (each till has its own printer).
 */
type Bytes = Uint8Array;
type Nav = Navigator & {
  bluetooth?: { requestDevice(o: unknown): Promise<BtDevice>; getDevices?(): Promise<BtDevice[]> };
  serial?: { requestPort(o?: unknown): Promise<SerialPortLike>; getPorts(): Promise<SerialPortLike[]> };
  usb?: { requestDevice(o: unknown): Promise<UsbDevice>; getDevices(): Promise<UsbDevice[]> };
};
type BtChar = { properties: { write: boolean; writeWithoutResponse: boolean }; writeValueWithoutResponse?(v: Bytes): Promise<void>; writeValue(v: Bytes): Promise<void> };
type BtService = { getCharacteristics(): Promise<BtChar[]> };
type BtDevice = { name?: string; gatt?: { connected: boolean; connect(): Promise<{ getPrimaryServices(): Promise<BtService[]> }> } };
type SerialPortLike = {
  open(o: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  getInfo?(): { usbVendorId?: number; usbProductId?: number };
};
type UsbEndpoint = { direction: "in" | "out"; type: string; endpointNumber: number };
type UsbDevice = {
  productName?: string;
  configuration: { interfaces: Array<{ interfaceNumber: number; alternate: { interfaceClass: number; endpoints: UsbEndpoint[] } }> } | null;
  opened: boolean;
  open(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  transferOut(ep: number, data: Bytes): Promise<unknown>;
};

export type Transport = "bluetooth" | "usb" | "serial" | "browser";
export type DeviceSettings = {
  printer: { transport: Transport; width: 58 | 80; autoPrint: boolean; name: string | null; baudRate: number };
  drawer: { onCash: boolean };
  scale: { baudRate: number; name: string | null };
};
const KEY = "itk-devices-v1";
export const DEFAULT_DEVICES: DeviceSettings = {
  printer: { transport: "browser", width: 80, autoPrint: false, name: null, baudRate: 9600 },
  drawer: { onCash: false },
  scale: { baudRate: 9600, name: null },
};

export function loadDevices(): DeviceSettings {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_DEVICES;
    const v = JSON.parse(raw) as Partial<DeviceSettings>;
    return { printer: { ...DEFAULT_DEVICES.printer, ...v.printer }, drawer: { ...DEFAULT_DEVICES.drawer, ...v.drawer }, scale: { ...DEFAULT_DEVICES.scale, ...v.scale } };
  } catch {
    return DEFAULT_DEVICES;
  }
}
export function saveDevices(v: DeviceSettings) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* private mode: settings last until the page closes */
  }
}

export function support() {
  const n = (typeof navigator === "undefined" ? {} : navigator) as Nav;
  return { bluetooth: Boolean(n.bluetooth), usb: Boolean(n.usb), serial: Boolean(n.serial), camera: typeof window !== "undefined" && "BarcodeDetector" in window };
}

// Printers commonly expose one of these Bluetooth LE services.
const BT_SERVICES = [
  "000018f0-0000-1000-8000-00805f9b34fb",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "0000ffe0-0000-1000-8000-00805f9b34fb",
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
];

let bt: { device: BtDevice; char: BtChar } | null = null;
let serialPort: SerialPortLike | null = null;
let usb: { device: UsbDevice; endpoint: number } | null = null;

async function btChar(device: BtDevice) {
  const server = await device.gatt!.connect();
  for (const service of await server.getPrimaryServices()) {
    for (const ch of await service.getCharacteristics()) if (ch.properties.write || ch.properties.writeWithoutResponse) return ch;
  }
  throw new Error("This Bluetooth device has no printer channel. Is it a receipt printer?");
}

/** Asks the person to pick a printer (must run from a click). Returns its name. */
export async function connectPrinter(transport: Exclude<Transport, "browser">, baudRate = 9600): Promise<string> {
  const n = navigator as Nav;
  if (transport === "bluetooth") {
    if (!n.bluetooth) throw new Error("This browser can't use Bluetooth. Use Chrome on Android or a computer.");
    const device = await n.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BT_SERVICES });
    bt = { device, char: await btChar(device) };
    return device.name ?? "Bluetooth printer";
  }
  if (transport === "serial") {
    if (!n.serial) throw new Error("This browser can't use serial/USB ports. Use Chrome or Edge on a computer.");
    const port = await n.serial.requestPort();
    await port.open({ baudRate });
    serialPort = port;
    return "USB/serial printer";
  }
  if (!n.usb) throw new Error("This browser can't use USB devices. Use Chrome or Edge.");
  const device = await n.usb.requestDevice({ filters: [{ classCode: 7 }] });
  usb = { device, endpoint: await openUsb(device) };
  return device.productName ?? "USB printer";
}

async function openUsb(device: UsbDevice) {
  if (!device.opened) await device.open();
  if (!device.configuration) await device.selectConfiguration(1);
  const iface = device.configuration!.interfaces.find((i) => i.alternate.interfaceClass === 7) ?? device.configuration!.interfaces[0];
  await device.claimInterface(iface.interfaceNumber);
  const out = iface.alternate.endpoints.find((e) => e.direction === "out" && e.type === "bulk");
  if (!out) throw new Error("This USB device has no printer output.");
  return out.endpointNumber;
}

/** Reconnects to a printer chosen before (USB and serial remember permission; Bluetooth may need a tap). */
async function reconnect(s: DeviceSettings["printer"]) {
  const n = navigator as Nav;
  if (s.transport === "serial" && !serialPort && n.serial) {
    const [port] = await n.serial.getPorts();
    if (port) {
      await port.open({ baudRate: s.baudRate }).catch(() => undefined);
      serialPort = port;
    }
  }
  if (s.transport === "usb" && !usb && n.usb) {
    const [device] = await n.usb.getDevices();
    if (device) usb = { device, endpoint: await openUsb(device) };
  }
  if (s.transport === "bluetooth" && bt && !bt.device.gatt?.connected) bt = { device: bt.device, char: await btChar(bt.device) };
  if (s.transport === "bluetooth" && !bt && n.bluetooth?.getDevices) {
    const [device] = await n.bluetooth.getDevices();
    if (device) bt = { device, char: await btChar(device) };
  }
}

export function printerReady(s: DeviceSettings["printer"]) {
  return s.transport === "serial" ? Boolean(serialPort) : s.transport === "usb" ? Boolean(usb) : s.transport === "bluetooth" ? Boolean(bt) : false;
}

/** Sends bytes to the connected printer. */
export async function sendToPrinter(s: DeviceSettings["printer"], data: Bytes) {
  await reconnect(s).catch(() => undefined);
  if (s.transport === "bluetooth") {
    if (!bt) throw new Error("Connect the Bluetooth printer first (Settings → Devices).");
    // BLE packets are small: send in chunks.
    for (let i = 0; i < data.length; i += 180) {
      const chunk = data.slice(i, i + 180);
      if (bt.char.properties.writeWithoutResponse && bt.char.writeValueWithoutResponse) await bt.char.writeValueWithoutResponse(chunk);
      else await bt.char.writeValue(chunk);
    }
    return;
  }
  if (s.transport === "serial") {
    if (!serialPort?.writable) throw new Error("Connect the USB/serial printer first (Settings → Devices).");
    const writer = serialPort.writable.getWriter();
    try {
      await writer.write(data);
    } finally {
      writer.releaseLock();
    }
    return;
  }
  if (s.transport === "usb") {
    if (!usb) throw new Error("Connect the USB printer first (Settings → Devices).");
    await usb.device.transferOut(usb.endpoint, data);
    return;
  }
  throw new Error("Choose a printer connection first.");
}

/* ------------------------------------------------------------------ */
/* Scales                                                              */
/* ------------------------------------------------------------------ */

let scalePort: SerialPortLike | null = null;

export async function connectScale(baudRate = 9600) {
  const n = navigator as Nav;
  if (!n.serial) throw new Error("This browser can't use serial/USB ports. Use Chrome or Edge on a computer.");
  const port = await n.serial.requestPort();
  await port.open({ baudRate });
  scalePort = port;
  return "Scale";
}

/** Grams from what a scale sends, e.g. "ST,GS,+  1.234kg", "W:  0.850 kg", "  1250 g". */
export function parseWeight(text: string): number | null {
  const matches = [...text.matchAll(/([+-]?\s*\d+(?:[.,]\d+)?)\s*(kg|g)\b/gi)];
  const last = matches.at(-1);
  if (!last) return null;
  const value = Number(last[1].replace(/\s+/g, "").replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(last[2].toLowerCase() === "kg" ? value * 1000 : value);
}

/** Reads the weight now on the scale (in grams). Some scales need a request byte first. */
export async function readScale(baudRate = 9600, timeoutMs = 2500): Promise<number> {
  const n = navigator as Nav;
  if (!scalePort && n.serial) {
    const [port] = await n.serial.getPorts();
    if (port) {
      await port.open({ baudRate }).catch(() => undefined);
      scalePort = port;
    }
  }
  if (!scalePort?.readable) throw new Error("Connect the scale first (Settings → Devices).");
  if (scalePort.writable) {
    const w = scalePort.writable.getWriter();
    await w.write(new Uint8Array([0x57, 0x0d])).catch(() => undefined); // "W\r": weight request on many scales
    w.releaseLock();
  }
  const reader = scalePort.readable.getReader();
  const decoder = new TextDecoder();
  let text = "";
  const timer = setTimeout(() => void reader.cancel().catch(() => undefined), timeoutMs);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      const grams = parseWeight(text);
      if (grams && /\n|\r/.test(text.slice(text.search(/\d/)))) return grams;
    }
  } finally {
    clearTimeout(timer);
    reader.releaseLock();
  }
  const grams = parseWeight(text);
  if (!grams) throw new Error("The scale didn't send a weight. Put the item on it and try again.");
  return grams;
}
