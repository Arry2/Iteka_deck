"use client";

import { waLink } from "@/lib/whatsapp";
import { StoreChat } from "./store-chat";
import { PayAheadBox } from "./payment-proof-form";
import { PoweredBy, telHref } from "@/components/support";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { PublicProduct, PublicVehicle, Storefront } from "@/lib/shop";
import { formatDate, formatDateTime, formatMoney, formatNumber, fromZonedInput, startOfZonedDay, toZonedInput, zonedInputFromNow } from "@/lib/format";
import { Field, inputClass, Modal, SearchInput, Spinner, useToast } from "@/components/ui";
import { LiquidBackground } from "@/components/liquid";
import { VEHICLE_TYPE_LABELS, VehicleArt } from "@/components/vehicle-art";
import { brandStyle, StoreHeader, useShopper, type Shopper } from "./store-chrome";

/* ---------------- Fallback artwork when a product has no photo ---------------- */
const CATEGORY_ART: Array<[RegExp, string, string]> = [
  [/audio|sound|speaker|headphone/i, "🎧", "from-violet-500 to-fuchsia-500"],
  [/comput|laptop|pc|it\b/i, "💻", "from-sky-500 to-indigo-500"],
  [/photo|camera|video/i, "📷", "from-amber-400 to-rose-500"],
  [/wear|watch/i, "⌚", "from-emerald-400 to-teal-500"],
  [/office|stationery|print/i, "🖨️", "from-slate-500 to-slate-700"],
  [/home|kitchen|appliance/i, "🏠", "from-orange-400 to-amber-500"],
  [/outdoor|camp|garden/i, "⛺", "from-lime-500 to-emerald-600"],
  [/power|solar|generator|battery|energy/i, "🔋", "from-yellow-400 to-orange-500"],
  [/tool|hardware|construct/i, "🛠️", "from-zinc-500 to-stone-700"],
  [/network|router|wifi/i, "📡", "from-cyan-500 to-blue-600"],
  [/display|monitor|screen|tv/i, "🖥️", "from-indigo-500 to-blue-600"],
  [/access|cable|charger/i, "🔌", "from-pink-500 to-rose-500"],
];
function artFor(category: string): [string, string] {
  const hit = CATEGORY_ART.find(([re]) => re.test(category));
  return hit ? [hit[1], hit[2]] : ["📦", "from-indigo-500 to-violet-500"];
}
const percentOff = (regular: number, now: number) => Math.round((1 - now / regular) * 100);

type CartLine = { id: number; qty: number };
// Pick-up and return times are the company's local time, whatever zone the customer's phone is in.
const toLocalInput = (d: Date) => toZonedInput(d);

function ProductArt({ product, className = "" }: { product: PublicProduct; className?: string }) {
  const [emoji, gradient] = artFor(product.category);
  return product.photos[0] ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={product.photos[0]} alt={product.name} loading="lazy" className={`size-full object-cover ${className}`} />
  ) : (
    <div className={`relative flex size-full items-center justify-center bg-gradient-to-br ${gradient}`}>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgb(255_255_255/0.45),transparent_55%)]" />
      <span className={`relative text-6xl drop-shadow-xl ${className}`}>{emoji}</span>
    </div>
  );
}

function Gallery({ photos, alt, fallback }: { photos: string[]; alt: string; fallback: React.ReactNode }) {
  const [i, setI] = useState(0);
  if (!photos.length) return <>{fallback}</>;
  return (
    <div>
      <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-slate-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={photos[i]} src={photos[i]} alt={alt} className="animate-fade-in size-full object-cover" />
        {photos.length > 1 ? (
          <>
            <button type="button" aria-label="Previous photo" onClick={() => setI((i - 1 + photos.length) % photos.length)} className="press absolute top-1/2 left-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-lg shadow">‹</button>
            <button type="button" aria-label="Next photo" onClick={() => setI((i + 1) % photos.length)} className="press absolute top-1/2 right-2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full bg-white/85 text-lg shadow">›</button>
          </>
        ) : null}
      </div>
      {photos.length > 1 ? (
        <div className="mt-2 flex gap-2 overflow-x-auto">
          {photos.map((p, n) => (
            <button key={p} type="button" onClick={() => setI(n)} className={`size-14 shrink-0 overflow-hidden rounded-lg ring-2 transition ${n === i ? "ring-[var(--brand)]" : "ring-transparent opacity-70 hover:opacity-100"}`}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function Price({ now, regular, money, big = false }: { now: number; regular: number; money: (c: number) => string; big?: boolean }) {
  return (
    <span className="flex flex-wrap items-baseline gap-x-2">
      <span className={`${big ? "text-2xl" : "text-lg"} font-black tracking-tight ${now < regular ? "text-rose-600" : "text-slate-900"}`}>{money(now)}</span>
      {now < regular ? <span className="text-sm text-slate-400 line-through">{money(regular)}</span> : null}
    </span>
  );
}

/* ---------------- Identical vehicles are listed once ---------------- */
export type VehicleGroup = { key: string; lead: PublicVehicle; units: PublicVehicle[]; freeNow: number; nextFreeAt: string | null };

function groupVehicles(vehicles: PublicVehicle[]): VehicleGroup[] {
  const map = new Map<string, PublicVehicle[]>();
  for (const v of vehicles) {
    const key = [v.name.trim().toLowerCase(), v.type, v.dailyRateCents, v.driverDailyCents, v.depositCents].join("|");
    map.set(key, [...(map.get(key) ?? []), v]);
  }
  return Array.from(map, ([key, list]) => {
    // Free units first, so a booking tries them before the ones out on hire.
    const units = [...list].sort((a, b) => Number(a.hiredNow) - Number(b.hiredNow) || (a.freeAt ?? "").localeCompare(b.freeAt ?? ""));
    const freeNow = units.filter((u) => !u.hiredNow).length;
    const times = units.map((u) => u.freeAt).filter((t): t is string => Boolean(t)).sort();
    return { key, lead: units.find((u) => u.photos.length) ?? units[0], units, freeNow, nextFreeAt: freeNow ? null : (times[0] ?? null) };
  });
}

/* ---------------- "Everything we offer" sliding ad ---------------- */
type AdSlide = { key: string; kind: "product" | "vehicle"; title: string; price: string; sub: string; photo: string | null; art: React.ReactNode; onPick: () => void };

function ServicesAd({ slides, label }: { slides: AdSlide[]; label: string }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setStill(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    if (paused || still || slides.length < 2) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % slides.length), 2000);
    return () => window.clearInterval(t);
  }, [paused, still, slides.length]);
  if (slides.length < 2) return null;
  const at = i % slides.length;
  return (
    <section className="mx-auto max-w-6xl px-4 sm:px-6" aria-roledescription="carousel" aria-label={label} data-reveal>
      <div
        className="glass relative overflow-hidden rounded-3xl"
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
      >
        <div className={`flex ${still ? "" : "transition-transform duration-700 ease-out"}`} style={{ transform: `translateX(-${at * 100}%)` }}>
          {slides.map((slide, n) => (
            <button
              key={slide.key}
              type="button"
              onClick={slide.onPick}
              aria-hidden={n !== at}
              tabIndex={n === at ? 0 : -1}
              className="flex w-full shrink-0 items-center gap-4 p-3 text-left sm:gap-6 sm:p-4"
            >
              <span className="relative h-20 w-28 shrink-0 overflow-hidden rounded-2xl bg-gradient-to-br from-sky-50 to-indigo-100 shadow-inner sm:h-24 sm:w-40">
                {slide.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={slide.photo} alt="" className="size-full object-cover" />
                ) : (
                  slide.art
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="brand-text block text-[11px] font-bold tracking-widest uppercase">{slide.kind === "vehicle" ? "🚗 Hire" : "🛍️ Shop"}</span>
                <span className="block truncate text-base font-black text-slate-900 sm:text-lg">{slide.title}</span>
                <span className="block text-xs text-slate-500">{slide.sub}</span>
              </span>
              <span className="hidden shrink-0 text-right sm:block">
                <span className="block text-lg font-black text-slate-900">{slide.price}</span>
                <span className="brand-text text-xs font-semibold">{slide.kind === "vehicle" ? "Check dates →" : "View →"}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="absolute right-3 bottom-2 flex gap-1">
          {slides.map((slide, n) => (
            <button
              key={slide.key}
              type="button"
              aria-label={`Show ${slide.title}`}
              onClick={() => setI(n)}
              className={`h-1.5 rounded-full transition-all ${n === at ? "w-4 bg-[var(--brand)]" : "w-1.5 bg-slate-300"}`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

export function StorefrontClient({
  shop: rawShop,
  products,
  vehicles,
  rates = [],
}: {
  shop: Storefront;
  products: PublicProduct[];
  vehicles: PublicVehicle[];
  /** Approximate prices in these currencies (1 foreign = rate company currency). */
  rates?: Array<{ currency: string; rate: string }>;
}) {
  // A section with nothing in it is hidden rather than shown empty.
  const shop = { ...rawShop, shopEnabled: rawShop.shopEnabled && products.length > 0, rentalsEnabled: rawShop.rentalsEnabled && (vehicles.length > 0 || !rawShop.shopEnabled) };
  const currency = shop.org.currency;
  const money = (cents: number) => formatMoney(cents, currency);
  /** "≈ $12.40 · ≈ €11.30" — the price in the currencies the company chose. */
  const approx = (cents: number) =>
    rates
      .filter((r) => Number(r.rate) > 0)
      .map((r) => `≈ ${formatMoney(Math.round(cents / Number(r.rate)), r.currency)}`)
      .join(" · ");
  const toast = useToast();
  const storageKey = `itekadeck-cart:${shop.org.slug}`;
  const [shopper] = useShopper(shop.org.slug);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [bump, setBump] = useState(0);
  const [added, setAdded] = useState<number | null>(null);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [step, setStep] = useState<"cart" | "checkout" | "done">("cart");
  const [placing, setPlacing] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<{ reference: string; totalCents: number; proofToken?: string; trackUrl?: string; whatsappLink?: string } | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", email: "", tin: "", fulfilment: "delivery", address: "", payment: "cash", note: "" });
  const [codeInput, setCodeInput] = useState("");
  const [discount, setDiscount] = useState<{ code: string; discountCents: number } | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [checkingCode, setCheckingCode] = useState(false);
  const [hire, setHire] = useState<VehicleGroup | null>(null);
  // Shop and Hire are separate tabs; each shows only its own items.
  const [view, setView] = useState<"shop" | "hire">(rawShop.shopEnabled && products.length > 0 ? "shop" : "hire");
  const groups = useMemo(() => groupVehicles(vehicles), [vehicles]);
  const [viewing, setViewing] = useState<PublicProduct | null>(null);

  // Restore / persist the cart for this shop (storage can be unavailable — that's fine).
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]") as CartLine[];
      const valid = saved.filter((l) => products.some((p) => p.id === l.id && p.inStock));
      if (valid.length) window.requestAnimationFrame(() => setCart(valid));
    } catch {
      /* ignore */
    }
  }, [storageKey, products]);
  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(cart));
    } catch {
      /* ignore */
    }
  }, [cart, storageKey]);
  // Signed-in customers don't retype their details.
  useEffect(() => {
    if (!shopper) return;
    window.requestAnimationFrame(() =>
      setForm((f) => ({ ...f, name: f.name || shopper.name, phone: f.phone || shopper.phone || "", email: f.email || shopper.email, address: f.address || shopper.address || "" })),
    );
  }, [shopper]);

  // #hire / #equipment links (and the browser's back button) pick the tab.
  useEffect(() => {
    const sync = () => {
      const h = window.location.hash;
      if (h === "#hire" && shop.rentalsEnabled) setView("hire");
      else if ((h === "#equipment" || h === "#shop") && shop.shopEnabled) setView("shop");
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [shop.rentalsEnabled, shop.shopEnabled]);
  function openTab(next: "shop" | "hire") {
    setView(next);
    const id = next === "hire" ? "hire" : "equipment";
    if (window.location.hash !== `#${id}`) window.history.pushState(null, "", `#${id}`);
    window.requestAnimationFrame(() => document.getElementById("catalogue")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }

  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const categories = useMemo(() => ["All", ...Array.from(new Set(products.map((p) => p.category)))], [products]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return products.filter((p) => (category === "All" || p.category === category) && (!q || [p.name, p.category, p.description ?? ""].some((f) => f.toLowerCase().includes(q))));
  }, [products, category, query]);
  const onSale = products.filter((p) => p.priceCents < p.regularPriceCents);

  const lines = cart.map((l) => ({ ...l, product: byId.get(l.id)! })).filter((l) => l.product);
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const subtotal = lines.reduce((s, l) => s + l.qty * l.product.priceCents, 0);
  const discountCents = discount ? Math.min(discount.discountCents, subtotal) : 0;
  // Only standard-rated (band B) items carry tax, the same rule as the order itself.
  const taxable = lines.reduce((s, l) => s + ((l.product.taxType ?? "B") === "B" ? l.qty * l.product.priceCents : 0), 0);
  const tax = Math.round(((subtotal > 0 ? taxable - (discountCents * taxable) / subtotal : 0) * shop.taxRate) / 10000);

  function add(p: PublicProduct, qty = 1) {
    setCart((c) => {
      const existing = c.find((l) => l.id === p.id);
      if (existing && existing.qty >= p.maxQty) {
        toast.push({ title: `Only ${p.maxQty} available`, tone: "info" });
        return c;
      }
      const next = Math.min(p.maxQty, (existing?.qty ?? 0) + qty);
      return existing ? c.map((l) => (l.id === p.id ? { ...l, qty: next } : l)) : [...c, { id: p.id, qty: next }];
    });
    setDiscount(null);
    setBump((b) => b + 1);
    setAdded(p.id);
    window.setTimeout(() => setAdded((a) => (a === p.id ? null : a)), 1200);
  }
  function setQty(id: number, qty: number) {
    const p = byId.get(id);
    setDiscount(null);
    setCart((c) => (qty <= 0 ? c.filter((l) => l.id !== id) : c.map((l) => (l.id === id ? { ...l, qty: Math.min(qty, p?.maxQty ?? qty) } : l))));
  }

  async function applyCode() {
    setCodeError(null);
    setCheckingCode(true);
    try {
      const res = await fetch(`/api/shop/${shop.org.slug}/discount`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: codeInput, items: lines.map((l) => ({ productId: l.id, quantity: l.qty })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "That code isn't valid.");
      setDiscount({ code: data.code, discountCents: data.discountCents });
    } catch (e) {
      setDiscount(null);
      setCodeError(e instanceof Error ? e.message : "That code isn't valid.");
    } finally {
      setCheckingCode(false);
    }
  }

  /** The WhatsApp message for an order: number, items, total, delivery and the tracking link. */
  function whatsappOrderText(order: { reference: string; totalCents: number; trackUrl?: string }) {
    return [
      `Hello ${shop.org.name}, I'd like to order:`,
      ...lines.map((l) => `• ${l.qty} × ${l.product.name} (${money(l.qty * l.product.priceCents)})`),
      discount ? `Discount code ${discount.code}: −${money(discountCents)}` : "",
      `Total: ${money(order.totalCents)}`,
      `Order number: ${order.reference}`,
      form.fulfilment === "delivery" ? `Deliver to: ${form.address}` : "I'll pick it up.",
      `Name: ${form.name}, ${form.phone}`,
      order.trackUrl ? `Track: ${order.trackUrl}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  }

  async function placeOrder(via?: "whatsapp") {
    setOrderError(null);
    setPlacing(true);
    // Opened now, while the tap still counts as the person's own action, so the browser doesn't block it.
    const chat = via === "whatsapp" && shop.whatsapp ? window.open("about:blank", "_blank") : null;
    try {
      const res = await fetch(`/api/shop/${shop.org.slug}/order`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, via, code: discount?.code, items: lines.map((l) => ({ productId: l.id, quantity: l.qty })) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not place the order.");
      if (via === "whatsapp" && shop.whatsapp) {
        const link = waLink(shop.whatsapp, whatsappOrderText(data));
        data.whatsappLink = link;
        if (chat) chat.location.href = link;
        else window.location.assign(link);
      }
      setPlaced(data);
      setCart([]);
      setDiscount(null);
      setCodeInput("");
      setStep("done");
    } catch (e) {
      chat?.close();
      setOrderError(e instanceof Error ? e.message : "Could not place the order.");
    } finally {
      setPlacing(false);
    }
  }

  const slides: AdSlide[] = useMemo(() => {
    const ps: AdSlide[] = shop.shopEnabled
      ? products.filter((p) => p.inStock).slice(0, 8).map((p) => ({
          key: `p${p.id}`,
          kind: "product",
          title: p.name,
          price: formatMoney(p.priceCents, currency),
          sub: p.priceCents < p.regularPriceCents ? `${percentOff(p.regularPriceCents, p.priceCents)}% off · ${p.category}` : p.category,
          photo: p.photos[0] ?? null,
          art: <ProductArt product={p} className="!text-3xl" />,
          onPick: () => { openTab("shop"); setViewing(p); },
        }))
      : [];
    const vs: AdSlide[] = shop.rentalsEnabled
      ? groups.slice(0, 8).map((g) => ({
          key: `v${g.key}`,
          kind: "vehicle",
          title: g.lead.name,
          price: `${formatMoney(g.lead.dailyRateCents, currency)}/day`,
          sub: g.freeNow ? `${g.freeNow} available now` : g.nextFreeAt ? `Hired · free ${formatDate(g.nextFreeAt)}` : "Hired",
          photo: g.lead.photos[0] ?? null,
          art: <VehicleArt type={g.lead.type} color={g.lead.color} className="absolute inset-x-1 bottom-1 h-16 w-[calc(100%-0.5rem)]" />,
          onPick: () => { openTab("hire"); setHire(g); },
        }))
      : [];
    // Alternate so both services show up within a few seconds.
    const mixed: AdSlide[] = [];
    for (let n = 0; n < Math.max(ps.length, vs.length); n++) {
      if (vs[n]) mixed.push(vs[n]);
      if (ps[n]) mixed.push(ps[n]);
    }
    return mixed;
  }, [products, groups, currency, shop.shopEnabled, shop.rentalsEnabled]);

  const heroVehicle = vehicles[Math.min(1, vehicles.length - 1)];
  const defaultHeadline = shop.shopEnabled && shop.rentalsEnabled ? ["Equipment to buy.", "Vehicles to hire."] : shop.rentalsEnabled ? ["Hire the right vehicle,", "ready when you are."] : ["Quality products,", "delivered to you."];
  const headline = shop.headline ? [shop.headline, ""] : defaultHeadline;

  return (
    <div className="min-h-screen" style={brandStyle(shop)}>
      <LiquidBackground />
      <StoreHeader
        shop={shop}
        shopper={shopper}
        nav={
          <>
            {shop.shopEnabled ? <a href="#equipment" onClick={(e) => { e.preventDefault(); openTab("shop"); }} className={`rounded-lg px-3 py-1.5 transition hover:bg-white/70 hover:text-slate-900 ${view === "shop" ? "bg-white/70 text-slate-900" : ""}`}>Shop</a> : null}
            {shop.rentalsEnabled ? <a href="#hire" onClick={(e) => { e.preventDefault(); openTab("hire"); }} className={`rounded-lg px-3 py-1.5 transition hover:bg-white/70 hover:text-slate-900 ${view === "hire" ? "bg-white/70 text-slate-900" : ""}`}>Vehicle hire</a> : null}
            {shop.about ? <a href="#about" className="rounded-lg px-3 py-1.5 transition hover:bg-white/70 hover:text-slate-900">About</a> : null}
            <a href="#contact" className="rounded-lg px-3 py-1.5 transition hover:bg-white/70 hover:text-slate-900">Contact</a>
          </>
        }
        right={
          shop.shopEnabled ? (
            <button type="button" onClick={() => { setStep("cart"); setCartOpen(true); }} className="brand-btn relative" aria-label={`Cart, ${count} items`}>
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 4h2l2.4 11h10.4L20 8H6.2M9.5 20a1 1 0 1 1-2 0 1 1 0 0 1 2 0Zm9 0a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z" />
              </svg>
              <span className="hidden sm:inline">Cart</span>
              {count > 0 ? (
                <span key={bump} className="cart-bump absolute -top-2 -right-2 flex size-5 items-center justify-center rounded-full bg-rose-500 text-[10px] font-black text-white shadow-lg ring-2 ring-white">{count}</span>
              ) : null}
            </button>
          ) : shop.phone ? (
            <a href={telHref(shop.phone)} className="brand-btn">Call us</a>
          ) : null
        }
      />

      {/* Hero */}
      <section id="top" className="relative overflow-hidden">
        <div className="brand-hero-glow pointer-events-none absolute inset-0" aria-hidden />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.2fr_1fr] md:py-20">
          <div data-reveal>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-semibold shadow-sm ring-1 ring-white backdrop-blur">
              <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" />
              <span className="brand-text">{shop.shopEnabled ? `Open for orders${shop.rentalsEnabled ? " & bookings" : ""}` : "Taking bookings"}</span>
            </span>
            <h1 translate={shop.headline ? "no" : undefined} className="mt-5 text-4xl leading-[1.05] font-black tracking-tight text-slate-900 sm:text-5xl">
              {headline[1] ? (
                <>
                  {headline[0]}
                  <br />
                  <span className="brand-gradient-text">{headline[1]}</span>
                </>
              ) : (
                <span className="brand-gradient-text">{headline[0]}</span>
              )}
            </h1>
            <p translate={shop.tagline ? "no" : undefined} className="mt-4 max-w-lg text-base leading-relaxed text-slate-600">{shop.tagline ?? `Order online from ${shop.org.name}. We confirm every order by phone.`}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              {shop.shopEnabled ? <a href="#equipment" onClick={(e) => { e.preventDefault(); openTab("shop"); }} className="brand-btn px-5 py-3 text-base">Shop now</a> : null}
              {shop.rentalsEnabled ? (
                <a href="#hire" onClick={(e) => { e.preventDefault(); openTab("hire"); }} className={shop.shopEnabled ? "press inline-flex items-center rounded-lg bg-white/70 px-5 py-3 text-base font-semibold text-slate-800 shadow-sm ring-1 ring-white backdrop-blur hover:bg-white" : "brand-btn px-5 py-3 text-base"}>
                  Hire a vehicle
                </a>
              ) : null}
            </div>
            <div className="mt-7 flex flex-wrap gap-2 text-xs font-medium text-slate-600">
              {["Pay on delivery or mobile money", "Confirmed by phone", shop.rentalsEnabled ? "With or without a driver" : "Track orders in your account"].map((t) => (
                <span key={t} className="rounded-full bg-white/60 px-3 py-1 ring-1 ring-white backdrop-blur">✓ {t}</span>
              ))}
            </div>
          </div>
          <div className="relative hidden h-80 md:block" data-reveal>
            {shop.rentalsEnabled && heroVehicle ? (
              <div className="float-slow glass absolute inset-x-6 top-10 overflow-hidden rounded-3xl p-4">
                {heroVehicle.photos[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={heroVehicle.photos[0]} alt="" className="h-40 w-full rounded-2xl object-cover" />
                ) : (
                  <VehicleArt type={heroVehicle.type} color={heroVehicle.color} className="h-40 w-full" />
                )}
                <p translate="no" className="mt-2 font-bold text-slate-900">{heroVehicle.name}</p>
                <p className="text-sm text-slate-500">from {money(heroVehicle.dailyRateCents)} / day</p>
              </div>
            ) : null}
            {shop.shopEnabled
              ? products.slice(0, shop.rentalsEnabled ? 2 : 3).map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { openTab("shop"); setViewing(p); }}
                    className={`glass absolute flex items-center gap-3 rounded-2xl p-3 text-left ${i === 0 ? "float-a top-0 right-0" : i === 1 ? "float-b bottom-6 left-0" : "float-c right-6 bottom-0"}`}
                  >
                    <span className="size-12 overflow-hidden rounded-xl shadow-lg">
                      <ProductArt product={p} className="!text-2xl" />
                    </span>
                    <span>
                      <span translate="no" className="block max-w-40 truncate text-sm font-bold text-slate-900">{p.name}</span>
                      <span className="brand-text block text-xs font-semibold">{money(p.priceCents)}</span>
                    </span>
                  </button>
                ))
              : null}
          </div>
        </div>
      </section>

      {/* Tabs: each holds only its own items */}
      <div id="catalogue" className="scroll-mt-20" />
      {shop.shopEnabled && shop.rentalsEnabled ? (
        <div className="mx-auto max-w-6xl px-4 pb-4 sm:px-6">
          <div role="tablist" aria-label="What are you looking for?" className="glass inline-flex rounded-2xl p-1">
            {(
              [
                ["shop", "🛍️ Shop", `${products.length} product${products.length === 1 ? "" : "s"}`],
                ["hire", "🚗 Vehicle hire", `${groups.reduce((n, g) => n + g.freeNow, 0)} of ${vehicles.length} free now`],
              ] as const
            ).map(([key, label, sub]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => openTab(key)}
                className={`press rounded-xl px-4 py-2 text-left transition sm:px-6 ${view === key ? "brand-chip-on shadow" : "text-slate-600 hover:bg-white/70"}`}
              >
                <span className="block text-sm font-bold">{label}</span>
                <span className="block text-[11px] opacity-80">{sub}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <ServicesAd slides={slides} label="Everything we offer" />

      {/* Deals strip */}
      {view === "shop" && shop.shopEnabled && onSale.length ? (
        <section className="mx-auto max-w-6xl px-4 sm:px-6" data-reveal>
          <div className="glass flex items-center gap-4 overflow-x-auto rounded-2xl p-3">
            <span className="shrink-0 rounded-xl bg-rose-500 px-3 py-2 text-xs font-black tracking-wide text-white uppercase shadow">Deals</span>
            {onSale.map((p) => (
              <button key={p.id} type="button" onClick={() => setViewing(p)} className="press flex shrink-0 items-center gap-2 rounded-xl bg-white/70 px-3 py-1.5 text-left ring-1 ring-white">
                <span translate="no" className="text-sm font-semibold text-slate-800">{p.name}</span>
                <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[11px] font-black text-rose-600">-{percentOff(p.regularPriceCents, p.priceCents)}%</span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {/* Products */}
      {view === "shop" && shop.shopEnabled ? (
        <section id="equipment" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6">
          <div data-reveal className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="brand-text text-xs font-bold tracking-widest uppercase">Shop</p>
              <h2 className="mt-1 text-3xl font-black tracking-tight text-slate-900">Our products</h2>
            </div>
            <SearchInput value={query} onChange={setQuery} placeholder="Search products…" className="w-full sm:w-72" />
          </div>
          <div data-reveal className="mt-5 flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <button key={c} type="button" onClick={() => setCategory(c)} className={`press rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${category === c ? "brand-chip-on" : "bg-white/60 text-slate-600 ring-1 ring-white backdrop-blur hover:bg-white"}`}>
                {c}
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="glass mt-6 rounded-2xl p-10 text-center text-sm text-slate-500">Nothing matches your search.</p>
          ) : (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {shown.map((p) => {
                const inCart = cart.find((l) => l.id === p.id)?.qty ?? 0;
                const sale = p.priceCents < p.regularPriceCents;
                return (
                  <article key={p.id} data-reveal className="glass glass-hover group flex flex-col overflow-hidden rounded-3xl">
                    <button type="button" onClick={() => setViewing(p)} className="relative h-44 overflow-hidden text-left" aria-label={`View ${p.name}`}>
                      <ProductArt product={p} className="transition-transform duration-500 ease-out group-hover:scale-110" />
                      <span className="absolute top-3 left-3 rounded-full bg-white/85 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 shadow">{p.category}</span>
                      {!p.inStock ? (
                        <span className="absolute top-3 right-3 rounded-full bg-slate-900/80 px-2.5 py-0.5 text-[11px] font-bold text-white">Sold out</span>
                      ) : sale ? (
                        <span className="absolute top-3 right-3 rounded-full bg-rose-500 px-2.5 py-0.5 text-[11px] font-black text-white shadow">-{percentOff(p.regularPriceCents, p.priceCents)}%</span>
                      ) : p.left ? (
                        <span className="absolute top-3 right-3 rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-bold text-white shadow">Only {p.left} left</span>
                      ) : null}
                      {p.photos.length > 1 ? <span className="absolute right-3 bottom-3 rounded-md bg-slate-900/70 px-1.5 py-0.5 text-[10px] font-bold text-white">📷 {p.photos.length}</span> : null}
                    </button>
                    <div className="flex flex-1 flex-col p-4">
                      <h3 translate="no" className="font-bold text-slate-900">{p.name}</h3>
                      {p.description ? <p translate="no" className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">{p.description}</p> : null}
                      <div className="mt-auto flex items-end justify-between gap-2 pt-4">
                        <div>
                          <Price now={p.priceCents} regular={p.regularPriceCents} money={money} />
                          <p className="text-[11px] text-slate-400">{sale && p.saleEndsAt ? `Sale ends ${formatDate(p.saleEndsAt)}` : `per ${p.unit}`}</p>
                          <p className={`text-[11px] font-semibold ${p.inStock ? "text-emerald-600" : "text-rose-600"}`}>{p.inStock ? `${formatNumber(p.stock)} in stock` : "Sold out"}</p>
                        </div>
                        <button type="button" disabled={!p.inStock} onClick={() => add(p)} className={`brand-btn px-3 py-2 text-xs ${added === p.id ? "!bg-emerald-500 !bg-none" : ""}`}>
                          {!p.inStock ? "Sold out" : added === p.id ? "Added ✓" : inCart ? `In cart (${inCart}) +` : "Add to cart"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* Vehicle hire */}
      {view === "hire" && shop.rentalsEnabled ? (
        <section id="hire" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-10 sm:px-6">
          <div data-reveal>
            <p className="brand-text text-xs font-bold tracking-widest uppercase">Hire</p>
            <h2 className="mt-1 text-3xl font-black tracking-tight text-slate-900">Cars, vans & trucks</h2>
            <p className="mt-1.5 text-sm text-slate-500">Pick your dates to see the price and availability instantly. We call you to confirm.</p>
          </div>
          {groups.length === 0 ? (
            <p className="glass mt-6 rounded-2xl p-10 text-center text-sm text-slate-500">No vehicles are listed right now — call us for options.</p>
          ) : (
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {groups.map((g) => {
                const v = g.lead;
                const allOut = g.freeNow === 0;
                return (
                  <article key={g.key} data-reveal className="glass glass-hover group flex flex-col overflow-hidden rounded-3xl">
                    <button type="button" onClick={() => setHire(g)} className="relative h-44 overflow-hidden bg-gradient-to-br from-sky-50 via-white to-indigo-100 text-left">
                      {v.photos[0] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={v.photos[0]} alt={v.name} loading="lazy" className={`absolute inset-0 size-full object-cover transition-transform duration-700 ease-out group-hover:scale-105 ${allOut ? "grayscale-[60%]" : ""}`} />
                      ) : (
                        <>
                          <div className="road-lines absolute inset-x-0 bottom-3 h-1" aria-hidden />
                          <VehicleArt type={v.type} color={v.color} className="absolute inset-x-5 bottom-3 h-32 w-[calc(100%-2.5rem)] transition-transform duration-700 ease-out group-hover:translate-x-3" />
                        </>
                      )}
                      <span className="absolute top-3 left-3 rounded-full bg-white/85 px-2.5 py-0.5 text-[11px] font-bold text-slate-700 shadow">{VEHICLE_TYPE_LABELS[v.type] ?? v.type}</span>
                      {allOut ? (
                        <span className="absolute top-3 right-3 rounded-full bg-slate-900/85 px-2.5 py-0.5 text-[11px] font-black text-white shadow">Hired</span>
                      ) : v.dailyRateCents < v.regularDailyRateCents ? (
                        <span className="absolute top-3 right-3 rounded-full bg-rose-500 px-2.5 py-0.5 text-[11px] font-black text-white shadow">-{percentOff(v.regularDailyRateCents, v.dailyRateCents)}% online</span>
                      ) : null}
                    </button>
                    <div className="flex flex-1 flex-col p-5">
                      <h3 translate="no" className="text-lg font-bold text-slate-900">{v.name}</h3>
                      <p className={`mt-1 text-xs font-semibold ${allOut ? "text-rose-600" : "text-emerald-600"}`}>
                        {allOut
                          ? `All ${g.units.length > 1 ? g.units.length + " " : ""}hired${g.nextFreeAt ? ` · next free ${formatDateTime(g.nextFreeAt)}` : ""}`
                          : `${g.freeNow} of ${g.units.length} available now`}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-medium text-slate-600">
                        {[v.year, v.seats ? `${v.seats} seats` : null, v.capacityKg ? `${formatNumber(v.capacityKg / 1000)} t` : null, v.transmission, v.fuel].filter(Boolean).map((t) => (
                          <span key={String(t)} className="rounded-md bg-white/70 px-2 py-0.5 ring-1 ring-slate-200">{t}</span>
                        ))}
                      </div>
                      {v.description ? <p translate="no" className="mt-2 line-clamp-3 text-xs leading-relaxed text-slate-500">{v.description}</p> : null}
                      <div className="mt-auto flex items-end justify-between gap-2 pt-5">
                        <div>
                          <Price now={v.dailyRateCents} regular={v.regularDailyRateCents} money={money} />
                          <p className="text-[11px] text-slate-400">per day{v.driverDailyCents ? ` · driver +${money(v.driverDailyCents)}` : ""}</p>
                        </div>
                        <button type="button" className="brand-btn px-4 py-2" onClick={() => setHire(g)}>{allOut ? "Book for later" : "Check dates"}</button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {/* About */}
      {shop.about ? (
        <section id="about" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-6 sm:px-6">
          <div data-reveal className="glass rounded-3xl p-6 sm:p-8">
            <p className="brand-text text-xs font-bold tracking-widest uppercase">About us</p>
            <p translate="no" className="mt-3 max-w-3xl text-base leading-relaxed whitespace-pre-line text-slate-700">{shop.about}</p>
          </div>
        </section>
      ) : null}

      {/* Contact */}
      <footer id="contact" className="mx-auto max-w-6xl scroll-mt-20 px-4 pt-6 pb-16 sm:px-6">
        <div data-reveal className="glass grid gap-6 rounded-3xl p-6 sm:grid-cols-3 sm:p-8">
          <div>
            <p className="text-lg font-black text-slate-900">{shop.org.name}</p>
            <p className="mt-1 text-sm text-slate-500">{shop.address ?? ""}</p>
          </div>
          <div className="text-sm">
            {shop.phone ? <a href={telHref(shop.phone)} className="block font-semibold text-slate-900 hover:underline">📞 {shop.phone}</a> : null}
            {shop.email ? <a href={`mailto:${shop.email}`} className="mt-1 block text-slate-600 hover:underline">✉️ {shop.email}</a> : null}
            <Link href={`/shop/${shop.org.slug}/account`} className="brand-text mt-2 block font-semibold hover:underline">{shopper ? "My account" : "Create an account / sign in"}</Link>
            <Link href={`/shop/${shop.org.slug}/track`} className="mt-1 block text-slate-600 hover:underline">Track an order or booking</Link>
            <Link href="/privacy" className="mt-1 block text-slate-500 hover:underline">Privacy</Link>
          </div>
          <p className="text-xs text-slate-400 sm:text-right">
            Orders are confirmed by phone before delivery.
            <br />
            <PoweredBy className="text-slate-500" />
          </p>
        </div>
      </footer>

      {/* Product detail */}
      {viewing ? (
        <Modal open onClose={() => setViewing(null)} title={viewing.name} description={viewing.category} width="max-w-2xl">
          <div className="grid gap-5 sm:grid-cols-2">
            <Gallery photos={viewing.photos} alt={viewing.name} fallback={<div className="aspect-[4/3] overflow-hidden rounded-2xl"><ProductArt product={viewing} /></div>} />
            <div className="flex flex-col">
              <Price now={viewing.priceCents} regular={viewing.regularPriceCents} money={money} big />
              {rates.length ? <p className="mt-0.5 text-xs text-slate-500">{approx(viewing.priceCents)}</p> : null}
              {viewing.priceCents < viewing.regularPriceCents && viewing.saleEndsAt ? <p className="mt-1 text-xs font-semibold text-rose-600">Sale ends {formatDate(viewing.saleEndsAt)}</p> : null}
              <p className={`mt-2 text-xs font-semibold ${viewing.inStock ? "text-emerald-600" : "text-slate-500"}`}>{viewing.inStock ? (viewing.left ? `Only ${viewing.left} left` : `${formatNumber(viewing.stock)} in stock`) : "Sold out"}</p>
              {viewing.description ? <p translate="no" className="mt-4 text-sm leading-relaxed whitespace-pre-line text-slate-600">{viewing.description}</p> : null}
              <button
                type="button"
                disabled={!viewing.inStock}
                onClick={() => { add(viewing); setViewing(null); }}
                className="brand-btn mt-auto w-full py-3 text-base"
              >
                {viewing.inStock ? "Add to cart" : "Sold out"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {/* Cart drawer */}
      {cartOpen ? (
        <div className="fixed inset-0 z-50">
          <div className="animate-fade-in absolute inset-0 bg-slate-900/30 backdrop-blur-sm" onClick={() => setCartOpen(false)} />
          <aside className="drawer-right glass glass-strong absolute inset-y-0 right-0 flex w-full max-w-md flex-col shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/60 px-5 py-4">
              <div>
                <h2 className="text-lg font-black tracking-tight text-slate-900">{step === "done" ? "Order placed" : step === "checkout" ? "Checkout" : "Your cart"}</h2>
                {step === "cart" ? <p className="text-xs text-slate-500">{count} item{count === 1 ? "" : "s"}</p> : null}
              </div>
              <button type="button" className="rounded-lg p-2 text-slate-500 transition hover:bg-white/70" onClick={() => setCartOpen(false)} aria-label="Close">✕</button>
            </div>

            {step === "done" && placed ? (
              <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-8 py-6 text-center">
                <div className="success-pop flex size-20 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 text-4xl text-white shadow-xl shadow-emerald-500/40">✓</div>
                <h3 className="mt-6 text-xl font-black tracking-tight text-slate-900">Thank you, {form.name.split(" ")[0]}!</h3>
                <p className="mt-2 text-sm text-slate-600">Order <span className="font-mono font-bold">{placed.reference}</span> · {money(placed.totalCents)}</p>
                <p className="mt-3 text-sm text-slate-500">{shop.org.name} will call you on <strong>{form.phone}</strong> to confirm {form.fulfilment === "delivery" ? "delivery" : "pick-up"}.</p>
                {placed.whatsappLink ? (
                  <a href={placed.whatsappLink} target="_blank" rel="noopener noreferrer" className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#25D366] px-5 py-2.5 text-sm font-bold text-white shadow">
                    <WhatsappGlyph /> Send the order on WhatsApp
                  </a>
                ) : null}
                <PayAheadBox slug={shop.org.slug} kind="order" reference={placed.reference} token={placed.proofToken} balanceCents={placed.totalCents} money={money} instructions={shop.paymentInstructions} payerName={form.name} />
                {placed.proofToken ? (
                  <Link href={`/shop/${shop.org.slug}/track?ref=${encodeURIComponent(placed.reference)}&t=${placed.proofToken}`} className="brand-text mt-4 text-sm font-semibold underline">
                    Track this order
                  </Link>
                ) : null}
                {!shopper && form.email ? <p className="mt-2 text-xs text-slate-500">We emailed the order number and a tracking link to {form.email}.</p> : null}
                {shopper ? (
                  <Link href={`/shop/${shop.org.slug}/account`} className="brand-btn mt-8">Track it in My account</Link>
                ) : (
                  <Link href={`/shop/${shop.org.slug}/account`} className="brand-text mt-6 text-sm font-semibold underline">Create an account to track future orders</Link>
                )}
                <button type="button" className="mt-3 text-sm font-semibold text-slate-500" onClick={() => setCartOpen(false)}>Continue shopping</button>
              </div>
            ) : lines.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
                <span className="text-5xl">🛒</span>
                <p className="font-semibold text-slate-900">Your cart is empty</p>
                <button type="button" className="press rounded-lg bg-white/70 px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-white" onClick={() => setCartOpen(false)}>Browse products</button>
              </div>
            ) : step === "cart" ? (
              <>
                <ul className="rows-enter flex-1 space-y-2 overflow-y-auto p-4">
                  {lines.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 rounded-2xl bg-white/70 p-3 ring-1 ring-white">
                      <span className="size-12 shrink-0 overflow-hidden rounded-xl"><ProductArt product={l.product} className="!text-xl" /></span>
                      <div className="min-w-0 flex-1">
                        <p translate="no" className="truncate text-sm font-semibold text-slate-900">{l.product.name}</p>
                        <Price now={l.product.priceCents} regular={l.product.regularPriceCents} money={(c) => formatMoney(c, currency)} />
                      </div>
                      <div className="flex items-center rounded-full bg-slate-900/5">
                        <button type="button" className="press size-8 rounded-full text-lg font-bold text-slate-600 hover:bg-white" onClick={() => setQty(l.id, l.qty - 1)} aria-label="Less">−</button>
                        <span className="w-6 text-center text-sm font-bold">{l.qty}</span>
                        <button type="button" className="press size-8 rounded-full text-lg font-bold text-slate-600 hover:bg-white" onClick={() => setQty(l.id, l.qty + 1)} aria-label="More">+</button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="space-y-2 border-t border-white/60 p-5 text-sm">
                  <div className="flex gap-2">
                    <input className={`${inputClass} font-mono uppercase`} value={codeInput} onChange={(e) => setCodeInput(e.target.value.toUpperCase())} placeholder="Discount code" aria-label="Discount code" />
                    <button type="button" className="press shrink-0 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white disabled:opacity-50" disabled={!codeInput.trim() || checkingCode} onClick={applyCode}>
                      {checkingCode ? <Spinner className="size-3.5" /> : "Apply"}
                    </button>
                  </div>
                  {codeError ? <p className="text-xs font-medium text-rose-600">{codeError}</p> : null}
                  <div className="flex justify-between text-slate-600"><span>Subtotal</span><span>{money(subtotal)}</span></div>
                  {discount ? (
                    <div className="flex justify-between font-semibold text-emerald-600">
                      <span>Code {discount.code} <button type="button" className="ml-1 text-xs text-slate-400 underline" onClick={() => setDiscount(null)}>remove</button></span>
                      <span>−{money(discountCents)}</span>
                    </div>
                  ) : null}
                  {tax ? <div className="flex justify-between text-slate-600"><span>Tax ({(shop.taxRate / 100).toFixed(shop.taxRate % 100 ? 2 : 0)}%)</span><span>{money(tax)}</span></div> : null}
                  <div className="flex justify-between pt-1 text-lg font-black text-slate-900"><span>Total</span><span>{money(subtotal - discountCents + tax)}</span></div>
                  {rates.length ? <p className="text-right text-xs text-slate-500">{approx(subtotal - discountCents + tax)}</p> : null}
                  <button type="button" className="brand-btn mt-2 w-full py-3 text-base" onClick={() => setStep("checkout")}>Checkout</button>
                  {!shopper ? (
                    <p className="text-center text-xs text-slate-500">
                      <Link href={`/shop/${shop.org.slug}/account`} className="brand-text font-semibold">Sign in</Link> to track your orders — or check out as a guest.
                    </p>
                  ) : null}
                </div>
              </>
            ) : (
              <CheckoutForm
                shop={shop}
                shopper={shopper ?? null}
                form={form}
                setForm={setForm}
                total={money(subtotal - discountCents + tax)}
                totalApprox={rates.length ? approx(subtotal - discountCents + tax) : ""}
                placing={placing}
                error={orderError}
                onBack={() => setStep("cart")}
                onSubmit={() => placeOrder()}
                onWhatsapp={shop.whatsappOrdering ? () => placeOrder("whatsapp") : undefined}
              />
            )}
          </aside>
        </div>
      ) : null}

      {hire ? <HireModal shop={shop} group={hire} shopper={shopper ?? null} onClose={() => setHire(null)} /> : null}
      {shop.whatsapp && !cartOpen && !hire && !viewing ? (
        <a
          href={waLink(shop.whatsapp, `Hello ${shop.org.name}, I have a question.`)}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Chat with ${shop.org.name} on WhatsApp`}
          className="press fixed bottom-5 left-5 z-30 flex size-13 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg shadow-black/20 print:hidden"
        >
          <WhatsappGlyph className="size-7" />
        </a>
      ) : null}
      {shop.aiHelper ? <StoreChat slug={shop.org.slug} companyName={shop.org.name} sells={shop.shopEnabled} hires={shop.rentalsEnabled} hidden={cartOpen || Boolean(hire) || Boolean(viewing)} /> : null}
    </div>
  );
}

type FormState = { name: string; phone: string; email: string; tin: string; fulfilment: string; address: string; payment: string; note: string };

function CheckoutForm({
  shop,
  shopper,
  form,
  setForm,
  total,
  totalApprox,
  placing,
  error,
  onBack,
  onSubmit,
  onWhatsapp,
}: {
  shop: Storefront;
  shopper: Shopper | null;
  form: FormState;
  setForm: React.Dispatch<React.SetStateAction<FormState>>;
  total: string;
  placing: boolean;
  error: string | null;
  onBack: () => void;
  onSubmit: () => void;
  totalApprox?: string;
  onWhatsapp?: () => void;
}) {
  return (
    <form className="flex flex-1 flex-col overflow-hidden" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      <div className="flex-1 space-y-4 overflow-y-auto p-5">
        {shopper ? <p className="brand-soft rounded-xl px-3 py-2 text-xs text-slate-700">Signed in as <strong>{shopper.email}</strong> — this order will appear in your account.</p> : null}
        <Field label="Full name">
          <input required className={inputClass} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} autoComplete="name" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Phone">
            <input required type="tel" className={inputClass} value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} autoComplete="tel" placeholder="+250 7…" />
          </Field>
          <Field label="Email" hint="optional">
            <input type="email" className={inputClass} value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} autoComplete="email" />
          </Field>
        </div>
        <Field label="TIN" hint="optional · for a VAT receipt">
          <input
            className={inputClass}
            value={form.tin}
            onChange={(e) => setForm((f) => ({ ...f, tin: e.target.value.replace(/[^\d\s-]/g, "").slice(0, 11) }))}
            inputMode="numeric"
            pattern="[0-9 -]{9,11}"
            title="A Rwanda TIN has 9 digits."
            placeholder="9 digits"
          />
        </Field>
        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-900/5 p-1">
          {[["delivery", "🚚 Delivery"], ["pickup", "🏬 Pick up"]].map(([key, label]) => (
            <button key={key} type="button" onClick={() => setForm((f) => ({ ...f, fulfilment: key }))} className={`press rounded-lg py-2 text-sm font-semibold transition ${form.fulfilment === key ? "bg-white text-slate-900 shadow" : "text-slate-500"}`}>
              {label}
            </button>
          ))}
        </div>
        {form.fulfilment === "delivery" ? (
          <Field label="Delivery address">
            <textarea required className={`${inputClass} min-h-16`} value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} autoComplete="street-address" />
          </Field>
        ) : (
          <p className="rounded-xl bg-white/60 p-3 text-xs text-slate-600 ring-1 ring-white">Pick up from: {shop.address ?? shop.org.name}</p>
        )}
        <Field label="Payment">
          <div className="grid gap-2">
            {[
              ["cash", `Pay on ${form.fulfilment === "delivery" ? "delivery" : "pick-up"} (cash)`],
              ["mobile_money", "Mobile money (we send a request when we confirm)"],
            ].map(([key, label]) => (
              <label key={key} className={`flex cursor-pointer items-center gap-3 rounded-xl p-3 text-sm ring-1 transition ${form.payment === key ? "brand-ring-on ring-transparent" : "bg-white/60 ring-white"}`}>
                <input type="radio" name="payment" style={{ accentColor: "var(--brand)" }} checked={form.payment === key} onChange={() => setForm((f) => ({ ...f, payment: key }))} />
                {label}
              </label>
            ))}
          </div>
        </Field>
        <Field label="Note" hint="optional">
          <input className={inputClass} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="Landmark, preferred time…" />
        </Field>
        {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p> : null}
      </div>
      <div className="border-t border-white/60 p-5">
        <div className="mb-3 flex justify-between text-lg font-black text-slate-900"><span>Total</span><span>{total}</span></div>
        {totalApprox ? <p className="-mt-2 mb-3 text-right text-xs text-slate-500">{totalApprox}</p> : null}
        <div className="flex gap-2">
          <button type="button" className="press rounded-lg bg-white/70 px-4 font-semibold text-slate-700 ring-1 ring-white" onClick={onBack}>Back</button>
          <button type="submit" className="brand-btn flex-1 py-3 text-base" disabled={placing}>
            {placing ? <Spinner /> : null}
            Place order
          </button>
        </div>
        {onWhatsapp ? (
          <button
            type="button"
            disabled={placing}
            onClick={(e) => {
              const f = e.currentTarget.form;
              if (f && !f.reportValidity()) return;
              onWhatsapp();
            }}
            className="press mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-[#25D366] py-3 text-base font-bold text-white shadow disabled:opacity-60"
          >
            <WhatsappGlyph /> Order on WhatsApp
          </button>
        ) : null}
      </div>
    </form>
  );
}

function HireModal({ shop, group, shopper, onClose }: { shop: Storefront; group: VehicleGroup; shopper: Shopper | null; onClose: () => void }) {
  const vehicle = group.lead;
  const ids = group.units.map((u) => u.id).join(",");
  const money = (cents: number) => formatMoney(cents, shop.org.currency);
  const [form, setForm] = useState(() => {
    // Tomorrow at 09:00 in the company's time zone — or, if every unit is out, the hour after one is back.
    const tomorrow = startOfZonedDay(startOfZonedDay(Date.now()) + 26 * 3600000) + 9 * 3600000;
    const back = group.nextFreeAt ? Math.ceil((new Date(group.nextFreeAt).getTime() + 3600000) / 3600000) * 3600000 : 0;
    const start = new Date(Math.max(tomorrow, back));
    return {
      startAt: toLocalInput(start),
      endAt: toLocalInput(new Date(start.getTime() + 2 * 86400000)),
      withDriver: false,
      pickupLocation: "",
      name: shopper?.name ?? "",
      phone: shopper?.phone ?? "",
      email: shopper?.email ?? "",
      note: "",
      code: "",
    };
  });
  const [appliedCode, setAppliedCode] = useState("");
  const [quote, setQuote] = useState<{ available: boolean; freeUnits?: number; units?: number; quote: { days: number; totalCents: number; driverCents: number; discountCents: number; depositCents: number }; code: string | null; codeError: string | null } | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ reference: string; totalCents: number; proofToken?: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const qs = new URLSearchParams({
          vehicleIds: ids,
          start: fromZonedInput(form.startAt).toISOString(),
          end: fromZonedInput(form.endAt).toISOString(),
          withDriver: String(form.withDriver),
          ...(appliedCode ? { code: appliedCode } : {}),
        });
        const res = await fetch(`/api/shop/${shop.org.slug}/quote?${qs}`, { signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Couldn't check these dates.");
        setQuote(data);
        setQuoteError(null);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setQuote(null);
          setQuoteError((e as Error).message);
        }
      }
    }, 300);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [form.startAt, form.endAt, form.withDriver, appliedCode, ids, shop.org.slug]);

  async function submit() {
    setError(null);
    setSending(true);
    try {
      const res = await fetch(`/api/shop/${shop.org.slug}/booking`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...form, code: quote?.code ?? undefined, vehicleIds: group.units.map((u) => u.id), startAt: fromZonedInput(form.startAt).toISOString(), endAt: fromZonedInput(form.endAt).toISOString() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Couldn't send the request.");
      setDone(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send the request.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={done ? "Request sent" : `Hire ${vehicle.name}`}
      description={done ? undefined : `${money(vehicle.dailyRateCents)} per day${vehicle.depositCents ? ` · deposit ${money(vehicle.depositCents)}` : ""}`}
      width="max-w-lg"
      footer={
        done ? (
          <button type="button" className="brand-btn" onClick={onClose}>Done</button>
        ) : (
          <>
            <button type="button" className="press rounded-lg bg-white/70 px-4 py-2 text-sm font-semibold text-slate-700 ring-1 ring-slate-200" onClick={onClose}>Cancel</button>
            <button type="button" className="brand-btn" disabled={sending || !quote?.available || !form.name.trim() || !form.phone.trim()} onClick={submit}>
              {sending ? <Spinner /> : null}
              Request booking
            </button>
          </>
        )
      }
    >
      {done ? (
        <div className="py-6 text-center">
          <div className="success-pop mx-auto flex size-16 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-teal-500 text-3xl text-white shadow-xl shadow-emerald-500/40">✓</div>
          <p className="mt-4 font-bold text-slate-900">Booking request <span className="font-mono">{done.reference}</span></p>
          <p className="mt-1 text-sm text-slate-600">{money(done.totalCents)} · {shop.org.name} will call {form.phone} to confirm.</p>
          <PayAheadBox slug={shop.org.slug} kind="booking" reference={done.reference} token={done.proofToken} balanceCents={done.totalCents} money={money} instructions={shop.paymentInstructions} payerName={form.name} />
          {done.proofToken ? (
            <Link href={`/shop/${shop.org.slug}/track?ref=${encodeURIComponent(done.reference)}&t=${done.proofToken}`} className="brand-text mt-4 inline-block text-sm font-semibold underline">
              Track this booking
            </Link>
          ) : null}
          {!shopper && form.email ? <p className="mt-2 text-xs text-slate-500">We emailed the booking number and a tracking link to {form.email}.</p> : null}
          {shopper ? <Link href={`/shop/${shop.org.slug}/account`} className="brand-text mt-3 inline-block text-sm font-semibold underline">Follow it in My account</Link> : null}
        </div>
      ) : (
        <div className="space-y-4">
          {group.freeNow === 0 && group.nextFreeAt ? (
            <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
              Out on hire right now. You can book it from {formatDateTime(group.nextFreeAt)} onwards.
            </p>
          ) : group.units.length > 1 ? (
            <p className="text-xs font-semibold text-emerald-700">{group.freeNow} of {group.units.length} available now</p>
          ) : null}
          <Gallery
            photos={vehicle.photos}
            alt={vehicle.name}
            fallback={<div className="flex items-center justify-center rounded-2xl bg-gradient-to-br from-sky-50 to-indigo-100 p-2"><VehicleArt type={vehicle.type} color={vehicle.color} className="h-24 w-56" /></div>}
          />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Pick-up">
              <input type="datetime-local" className={inputClass} value={form.startAt} min={zonedInputFromNow()} max={zonedInputFromNow(365 * 86400000)} onChange={(e) => setForm((f) => ({ ...f, startAt: e.target.value }))} />
            </Field>
            <Field label="Return">
              <input type="datetime-local" className={inputClass} value={form.endAt} min={form.startAt || zonedInputFromNow()} max={zonedInputFromNow(2 * 365 * 86400000)} onChange={(e) => setForm((f) => ({ ...f, endAt: e.target.value }))} />
            </Field>
          </div>
          <div className={`flex items-center justify-between rounded-2xl p-4 ring-1 transition-colors ${quoteError || quote?.available === false ? "bg-rose-50/80 ring-rose-200" : quote ? "bg-emerald-50/80 ring-emerald-200" : "bg-white/60 ring-slate-200"}`}>
            <div>
              <p className={`text-sm font-semibold ${quoteError || quote?.available === false ? "text-rose-700" : "text-emerald-700"}`}>
                {quoteError ??
                  (quote
                    ? quote.available
                      ? `✓ Available${quote.units && quote.units > 1 ? ` (${quote.freeUnits} of ${quote.units})` : ""} · ${quote.quote.days} day${quote.quote.days === 1 ? "" : "s"}`
                      : `All booked on these dates${group.nextFreeAt ? ` — next free ${formatDateTime(group.nextFreeAt)}` : " — try others"}`
                    : "Checking…")}
              </p>
              {quote?.quote.discountCents ? <p className="text-xs font-semibold text-emerald-700">Code {quote.code}: −{money(quote.quote.discountCents)}</p> : null}
            </div>
            <p className="text-xl font-black text-slate-900">{quote ? money(quote.quote.totalCents) : "—"}</p>
          </div>
          {vehicle.driverDailyCents > 0 ? (
            <label className="flex items-center gap-3 rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-200">
              <input type="checkbox" className="size-4" style={{ accentColor: "var(--brand)" }} checked={form.withDriver} onChange={(e) => setForm((f) => ({ ...f, withDriver: e.target.checked }))} />
              <span><span className="font-semibold text-slate-900">Add a driver</span> <span className="text-slate-500">+{money(vehicle.driverDailyCents)} / day</span></span>
            </label>
          ) : null}
          <div>
            <div className="flex gap-2">
              <input className={`${inputClass} font-mono uppercase`} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))} placeholder="Discount code (optional)" aria-label="Discount code" />
              <button type="button" className="press shrink-0 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white disabled:opacity-50" disabled={!form.code.trim()} onClick={() => setAppliedCode(form.code.trim())}>Apply</button>
            </div>
            {appliedCode && quote?.codeError ? <p className="mt-1 text-xs font-medium text-rose-600">{quote.codeError}</p> : null}
          </div>
          <Field label="Pick-up place" hint="optional">
            <input className={inputClass} value={form.pickupLocation} onChange={(e) => setForm((f) => ({ ...f, pickupLocation: e.target.value }))} placeholder="Our office, airport, your hotel…" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Your name">
              <input className={inputClass} value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} autoComplete="name" />
            </Field>
            <Field label="Phone">
              <input type="tel" className={inputClass} value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} autoComplete="tel" placeholder="+250 7…" />
            </Field>
          </div>
          <Field label="Email" hint="optional">
            <input type="email" className={inputClass} value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} autoComplete="email" />
          </Field>
          {error ? <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p> : null}
        </div>
      )}
    </Modal>
  );
}

function WhatsappGlyph({ className = "size-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M12 2a9.9 9.9 0 0 0-8.5 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}
