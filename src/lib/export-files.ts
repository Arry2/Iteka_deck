import "server-only";

import ExcelJS from "exceljs";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { APP_TIME_ZONE } from "@/lib/format";
import type { Cell, Column, ExportTable } from "@/lib/export-data";

/** Turns an export table into a CSV, Excel or PDF file. */

export type ExportMeta = { company: string; currency: string; exportedBy: string; exportedAt: Date };

const WALL = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** The date and time as the business sees it (its time zone), as "YYYY-MM-DD HH:MM". */
function wallText(d: Date, withTime: boolean) {
  const p = Object.fromEntries(WALL.formatToParts(d).map((x) => [x.type, x.value]));
  return withTime ? `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}` : `${p.year}-${p.month}-${p.day}`;
}

/** A Date whose UTC fields are the business's local time, for Excel (which has no time zones). */
function wallDate(d: Date) {
  const p = Object.fromEntries(WALL.formatToParts(d).map((x) => [x.type, Number(x.value)]));
  return new Date(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute));
}

const asDate = (v: Cell) => (v instanceof Date ? v : typeof v === "string" && /^\d{4}-\d\d-\d\d/.test(v) ? new Date(v) : null);

function text(col: Column, v: Cell, currency?: string): string {
  if (v === null || v === undefined || v === "") return "";
  if (col.kind === "date" || col.kind === "datetime") {
    const d = asDate(v);
    return d ? wallText(d, col.kind === "datetime") : String(v);
  }
  if (col.kind === "money") {
    const n = Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return currency ? `${n}` : n;
  }
  if (col.kind === "int") return Number(v).toLocaleString("en-US");
  return String(v);
}

/* ------------------------------- CSV ---------------------------------- */

export function toCsv(table: ExportTable) {
  const cell = (s: string) => {
    let out = s;
    if (/^[=+\-@\t\r]/.test(out)) out = `'${out}`; // no formulas when opened in a spreadsheet
    return /[",\n\r]/.test(out) ? `"${out.replace(/"/g, '""')}"` : out;
  };
  const raw = (col: Column, v: Cell) => (col.kind === "money" ? (v === null ? "" : Number(v).toFixed(2)) : col.kind === "int" ? String(v ?? "") : text(col, v));
  const lines = [table.columns.map((c) => cell(c.header)).join(",")];
  for (const row of table.rows) lines.push(table.columns.map((c) => cell(raw(c, row[c.key] ?? null))).join(","));
  return Buffer.from("﻿" + lines.join("\r\n") + "\r\n", "utf8");
}

/* ------------------------------- Excel -------------------------------- */

export async function toXlsx(table: ExportTable, meta: ExportMeta) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Itekadeck";
  wb.created = meta.exportedAt;
  const ws = wb.addWorksheet(table.title.slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
  ws.columns = table.columns.map((c) => ({
    header: c.header,
    key: c.key,
    width: Math.min(48, Math.max(c.header.length + 2, c.kind === "money" ? 14 : c.kind === "datetime" ? 18 : c.kind === "date" ? 12 : c.kind === "int" ? 10 : 16)),
    style:
      c.kind === "money"
        ? { numFmt: "#,##0.00" }
        : c.kind === "int"
          ? { numFmt: "#,##0" }
          : c.kind === "datetime"
            ? { numFmt: "yyyy-mm-dd hh:mm" }
            : c.kind === "date"
              ? { numFmt: "yyyy-mm-dd" }
              : {},
  }));
  for (const row of table.rows) {
    const values: Record<string, unknown> = {};
    for (const c of table.columns) {
      const v = row[c.key] ?? null;
      if (v === null) continue;
      if (c.kind === "date" || c.kind === "datetime") {
        const d = asDate(v);
        values[c.key] = d ? wallDate(d) : String(v);
      } else if (c.kind === "money" || c.kind === "int") values[c.key] = Number(v);
      else values[c.key] = String(v); // always text: nothing typed by a user becomes a formula
    }
    ws.addRow(values);
  }
  // Text columns: widen to fit the longest value (up to a limit).
  table.columns.forEach((c, i) => {
    if (c.kind !== "text") return;
    const longest = table.rows.reduce((n, r) => Math.max(n, String(r[c.key] ?? "").length), c.header.length);
    ws.getColumn(i + 1).width = Math.min(48, Math.max(10, longest + 2));
  });
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F766E" } };
  header.alignment = { vertical: "middle" };
  header.height = 20;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: table.columns.length } };

  // Totals under the money columns, as live formulas.
  if (table.rows.length && table.columns.some((c) => c.total)) {
    const last = table.rows.length + 1;
    const totals: Record<string, unknown> = {};
    table.columns.forEach((c, i) => {
      const letter = ws.getColumn(i + 1).letter;
      if (c.total) totals[c.key] = { formula: `SUBTOTAL(9,${letter}2:${letter}${last})` };
    });
    const firstText = table.columns.find((c) => !c.total);
    if (firstText) totals[firstText.key] = "Total (visible rows)";
    const row = ws.addRow(totals);
    row.font = { bold: true };
    row.border = { top: { style: "thin" } };
  }

  const about = wb.addWorksheet("About");
  about.columns = [{ width: 18 }, { width: 48 }];
  about.addRows([
    ["Company", meta.company],
    ["Report", table.title],
    ["Rows", table.rows.length],
    ["Amounts in", meta.currency],
    ["Times in", APP_TIME_ZONE],
    ["Exported", wallText(meta.exportedAt, true)],
    ["Exported by", meta.exportedBy],
    ["Made with", "Itekadeck"],
  ]);
  about.getColumn(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/* -------------------------------- PDF --------------------------------- */

/** The built-in PDF fonts only cover Western European letters: replace the rest. */
function safe(s: string) {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function fit(font: PDFFont, size: number, s: string, width: number) {
  let out = safe(s.replace(/\s+/g, " ").trim());
  if (font.widthOfTextAtSize(out, size) <= width) return out;
  while (out.length > 1 && font.widthOfTextAtSize(out + "...", size) > width) out = out.slice(0, -1);
  return out + "...";
}

export async function toPdf(table: ExportTable, meta: ExportMeta) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${meta.company} - ${table.title}`);
  pdf.setCreator("Itekadeck");
  pdf.setProducer("Itekadeck");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const cols = table.columns.filter((c) => c.pdf);
  const W = 841.89, H = 595.28; // A4 landscape
  const margin = 32, size = 8.5, rowH = 17;
  const usable = W - margin * 2;
  const weight = (c: Column) => c.pdfWidth ?? (c.kind === "money" ? 0.9 : c.kind === "int" ? 0.6 : 1);
  const totalWeight = cols.reduce((n, c) => n + weight(c), 0);
  const widths = cols.map((c) => (weight(c) / totalWeight) * usable);
  const xs = widths.map((_, i) => margin + widths.slice(0, i).reduce((a, b) => a + b, 0));
  const accent = rgb(0.06, 0.46, 0.43), ink = rgb(0.06, 0.09, 0.16), quiet = rgb(0.4, 0.45, 0.53), zebra = rgb(0.96, 0.97, 0.99);

  let page: PDFPage;
  let y = 0;
  const pages: PDFPage[] = [];
  const cellText = (p: PDFPage, c: Column, i: number, s: string, f: PDFFont, color = ink) => {
    const t = fit(f, size, s, widths[i] - 8);
    const right = c.kind === "money" || c.kind === "int";
    const x = right ? xs[i] + widths[i] - 4 - f.widthOfTextAtSize(t, size) : xs[i] + 4;
    p.drawText(t, { x, y: y - 12, size, font: f, color });
  };
  const newPage = () => {
    page = pdf.addPage([W, H]);
    pages.push(page);
    y = H - margin;
    if (pages.length === 1) {
      page.drawText(safe(meta.company), { x: margin, y: y - 16, size: 16, font: bold, color: ink });
      page.drawText(safe(table.title), { x: margin, y: y - 34, size: 12, font: bold, color: accent });
      const info = `${table.rows.length} row${table.rows.length === 1 ? "" : "s"} · amounts in ${meta.currency} · exported ${wallText(meta.exportedAt, true)} by ${meta.exportedBy}`;
      page.drawText(safe(info), { x: margin, y: y - 50, size: 8.5, font, color: quiet });
      y -= 64;
    }
    page.drawRectangle({ x: margin, y: y - rowH, width: usable, height: rowH, color: accent });
    cols.forEach((c, i) => cellText(page, c, i, c.header, bold, rgb(1, 1, 1)));
    y -= rowH;
  };
  newPage();

  table.rows.forEach((row, n) => {
    if (y - rowH < margin + 20) newPage();
    if (n % 2 === 1) page.drawRectangle({ x: margin, y: y - rowH, width: usable, height: rowH, color: zebra });
    cols.forEach((c, i) => cellText(page, c, i, text(c, row[c.key] ?? null), font));
    y -= rowH;
  });

  if (table.rows.length === 0) {
    page!.drawText("Nothing to show yet.", { x: margin + 4, y: y - 14, size: 10, font, color: quiet });
    y -= rowH;
  } else if (cols.some((c) => c.total)) {
    if (y - rowH < margin + 20) newPage();
    page!.drawLine({ start: { x: margin, y }, end: { x: margin + usable, y }, thickness: 1, color: ink });
    cols.forEach((c, i) => {
      if (i === 0) cellText(page!, c, i, "Total", bold);
      if (!c.total) return;
      const sum = table.rows.reduce((s, r) => s + Number(r[c.key] ?? 0), 0);
      cellText(page!, c, i, text(c, c.kind === "money" ? Math.round(sum * 100) / 100 : sum), bold);
    });
  }

  const hidden = table.columns.length - cols.length;
  pages.forEach((p, i) => {
    const foot = `Itekadeck · ${safe(meta.company)} · ${table.title}${hidden ? ` · ${hidden} more column${hidden === 1 ? "" : "s"} in the Excel download` : ""}`;
    p.drawText(safe(foot), { x: margin, y: 16, size: 7.5, font, color: quiet });
    const num = `Page ${i + 1} of ${pages.length}`;
    p.drawText(num, { x: W - margin - font.widthOfTextAtSize(num, 7.5), y: 16, size: 7.5, font, color: quiet });
  });
  return Buffer.from(await pdf.save());
}
