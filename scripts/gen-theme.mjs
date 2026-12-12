// Generates the colour theme in src/app/globals.css (between the THEME markers):
//  1. Brand: Tailwind's indigo/violet/purple/fuchsia shades become teal/cyan,
//     one step deeper so text and buttons keep good contrast.
//  2. Dark mode: [data-theme=dark] (or "system" on a dark device) swaps the
//     light and dark ends of every colour family, turns white cards into dark
//     surfaces, and leaves solid buttons and dark panels as they are.
// Run: node scripts/gen-theme.mjs
import { readFileSync, writeFileSync } from "node:fs";

const tw = readFileSync(new URL("../node_modules/tailwindcss/theme.css", import.meta.url), "utf8");
const color = (fam, step) => {
  const m = tw.match(new RegExp(`--color-${fam}-${step}:\\s*([^;]+);`));
  if (!m) throw new Error(`no ${fam}-${step}`);
  return m[1].trim();
};
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const shift = { 50: 50, 100: 100, 200: 200, 300: 300, 400: 500, 500: 600, 600: 700, 700: 800, 800: 900, 900: 950, 950: 950 };
const BRAND = { indigo: "teal", violet: "cyan", purple: "cyan", fuchsia: "cyan" };

// Light-mode value of every family we touch (brand families already remapped).
const light = (fam, step) => (BRAND[fam] ? color(BRAND[fam], shift[step]) : color(fam, step));

let theme = "  /* Brand colour: teal (was indigo/violet) */\n";
for (const fam of Object.keys(BRAND)) for (const s of STEPS) theme += `  --color-${fam}-${s}: ${light(fam, s)};\n`;

// ---- Dark mode ---------------------------------------------------------
const FAMILIES = ["indigo", "violet", "purple", "fuchsia", "rose", "red", "emerald", "green", "amber", "yellow", "orange", "sky", "blue", "cyan", "teal", "pink", "lime"];
const flip = { 50: 950, 100: 900, 200: 800, 300: 700, 700: 300, 800: 200, 900: 100, 950: 50 };
const slateFlip = { 50: 950, 100: 900, 200: 800, 300: 700, 400: 500, 500: 400, 600: 300, 700: 200, 800: 100, 900: 50, 950: 50 };
const darkVars = [];
for (const fam of FAMILIES) {
  for (const s of STEPS) {
    if (!(s in flip)) continue;
    let v = light(fam, flip[s]);
    // Brand text on dark backgrounds: a lighter teal reads better.
    darkVars.push(`--color-${fam}-${s}: ${v};`);
  }
}
for (const s of STEPS) darkVars.push(`--color-slate-${s}: ${s === 900 || s === 950 ? "oklch(96% 0.007 247)" : color("slate", slateFlip[s])};`);
for (const s of STEPS) darkVars.push(`--color-gray-${s}: ${color("gray", slateFlip[s])};`);
// Brand buttons in dark: a little brighter so they glow against the dark page.
darkVars.push(`--color-indigo-600: ${color("teal", 600)};`, `--color-indigo-500: ${color("teal", 500)};`, `--color-violet-600: ${color("cyan", 600)};`);

// Elements that are dark (or solid colour) by design keep their light-mode shades.
const resetFam = (fam) => STEPS.map((s) => `--color-${fam}-${s}: ${light(fam, s)};`).join(" ");
const slateReset = STEPS.map((s) => `--color-slate-${s}: ${color("slate", s)};`).join(" ");
const solid = FAMILIES.map((fam) => `.bg-${fam}-500, .bg-${fam}-600, .bg-${fam}-700`).join(", ");

const SURFACE = "oklch(23.5% 0.013 172)"; // cards (matches the app's dark --surface)
const LINE = "oklch(100% 0 0 / 0.09)";
const esc = (c) => c.replace(/[:/.[\]]/g, (m) => `\\${m}`);
const whites = [];
for (const pre of ["", "hover:", "focus:"]) {
  const sel = (c) => (pre ? `.${esc(pre + c)}:${pre.slice(0, -1)}` : `.${esc(c)}`);
  whites.push(`${sel("bg-white")} { background-color: ${SURFACE}; }`);
  for (const o of [40, 50, 55, 60, 70, 75, 80, 85, 90]) whites.push(`${sel(`bg-white/${o}`)} { background-color: color-mix(in oklab, ${SURFACE} ${o}%, transparent); }`);
}
for (const o of [60, 70]) {
  whites.push(`.${esc(`border-white/${o}`)} { border-color: ${LINE}; }`);
  whites.push(`.${esc(`divide-white/${o}`)} > :not(:last-child) { border-color: ${LINE}; }`);
}
whites.push(`.ring-white, .${esc("ring-white/70")}, .${esc("ring-white/40")} { --tw-ring-color: ${LINE}; }`);
whites.push(`.via-white { --tw-gradient-via: ${SURFACE}; }`);

// Hand-made pieces of the dark look ("&" is the dark-mode root selector).
const EXTRA = `
& body { background-color: oklch(17% 0.02 260); }
& .liquid-bg { background: linear-gradient(180deg, #0b1120 0%, #0f172a 100%); }
& .liquid-bg span { opacity: 0.22; }
& .liquid-bg::after { opacity: 0.02; }
& .glass { background: linear-gradient(155deg, rgb(255 255 255 / 0.05) 0%, rgb(255 255 255 / 0) 36%), linear-gradient(135deg, rgb(30 41 59 / 0.82), rgb(30 41 59 / 0.66)); border-color: rgb(255 255 255 / 0.08); box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.06), 0 12px 32px -16px rgb(0 0 0 / 0.6); }
& .glass-strong { background: rgb(30 41 59 / 0.94); }
& .glass-hover:hover { box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.08), 0 22px 44px -18px rgb(20 184 166 / 0.25); }
& .skeleton { background: linear-gradient(90deg, rgb(51 65 85 / 0.6), rgb(19 78 74 / 0.6), rgb(51 65 85 / 0.6)); background-size: 200% 100%; }
& .skeleton::after { background: linear-gradient(100deg, transparent 20%, rgb(255 255 255 / 0.06) 50%, transparent 80%); }
& * { scrollbar-color: rgb(71 85 105) transparent; }
& *::-webkit-scrollbar-thumb { background-color: rgb(71 85 105); }
& .shadow-slate-900\\/15, & .shadow-2xl { --tw-shadow-color: rgb(0 0 0 / 0.5); }
& :is(.bg-slate-900, .bg-slate-950) { box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.12); }
& ::placeholder { color: oklch(55% 0.03 257); }
& img:not([src$=".svg"]) { filter: brightness(0.95); }
`;

const darkBlock = (sel) => `${sel} {
  color-scheme: dark;
  --glass-tint: 30 41 59;
  ${darkVars.join("\n  ")}
}
${sel} :is(${solid}, .bg-slate-700, .bg-slate-800, .bg-slate-900, .bg-slate-950, .glass-dark, .liquid-fill, .keep-colors) { ${slateReset} }
${FAMILIES.map((fam) => `${sel} :is(.bg-${fam}-500, .bg-${fam}-600, .bg-${fam}-700) { ${resetFam(fam)} }`).join("\n")}
${whites.map((w) => `${sel} ${w}`).join("\n")}
${EXTRA.replaceAll("&", sel)}`;

const out = `/* THEME:BEGIN (generated by scripts/gen-theme.mjs, do not edit by hand) */
@theme {
${theme}}

@media screen {
${darkBlock(':root[data-theme="dark"]')}
}
@media screen and (prefers-color-scheme: dark) {
${darkBlock(':root[data-theme="system"]')}
}
/* THEME:END */`;

const file = new URL("../src/app/globals.css", import.meta.url);
let css = readFileSync(file, "utf8");
css = css.includes("/* THEME:BEGIN") ? css.replace(/\/\* THEME:BEGIN[\s\S]*?\/\* THEME:END \*\//, out) : css.replace('@import "tailwindcss";\n', `@import "tailwindcss";\n\n${out}\n`);
writeFileSync(file, css);
console.log("theme written", out.length, "chars");
