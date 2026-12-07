"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { BookingRow, BookingsBoard, VehicleRow } from "@/lib/fleet-queries";
import { api } from "@/lib/client";
import { centsToInput, formatMoney, formatZoned, fromZonedInput, startOfZonedDay, startOfZonedMonth, toZonedInput, zonedParts } from "@/lib/format";
import { Badge, btn, Card, ConfirmDialog, EmptyState, Field, inputClass, Modal, SearchInput, Spinner, useToast } from "@/components/ui";
import { useCurrency, useWorkspace } from "@/components/currency";
import { CountUp } from "@/components/count-up";
import { VEHICLE_TYPE_LABELS, VehicleArt } from "@/components/vehicle-art";

const DAY = 86_400_000;
const DAY_PX = 58;
const WINDOW_DAYS = 21;

type Tone = "amber" | "indigo" | "emerald" | "slate" | "rose";
const STATUS: Record<string, { label: string; tone: Tone; bar: string }> = {
  request: { label: "Request", tone: "amber", bar: "bar-request" },
  confirmed: { label: "Confirmed", tone: "indigo", bar: "bg-gradient-to-r from-indigo-500 to-violet-500 text-white" },
  active: { label: "On hire", tone: "emerald", bar: "bg-gradient-to-r from-emerald-500 to-teal-500 text-white" },
  completed: { label: "Completed", tone: "slate", bar: "bg-slate-300/90 text-slate-700" },
  cancelled: { label: "Cancelled", tone: "rose", bar: "hidden" },
};
const PAYMENT: Record<string, { label: string; tone: Tone }> = {
  unpaid: { label: "Unpaid", tone: "rose" },
  deposit: { label: "Deposit", tone: "amber" },
  paid: { label: "Paid", tone: "emerald" },
  refunded: { label: "Refunded", tone: "slate" },
};
type Step = {
  to: string;
  label: string;
  primary?: boolean;
  /** Can't be undone by the person pressing it, so ask first and keep it off the one-click list rows. */
  careful?: boolean;
  /** Owners and admins only. */
  managers?: boolean;
};
const NEXT_STEPS: Record<string, Step[]> = {
  request: [
    { to: "confirmed", label: "Confirm", primary: true },
    { to: "cancelled", label: "Decline" },
  ],
  confirmed: [
    { to: "active", label: "Start hire", primary: true },
    { to: "cancelled", label: "Cancel" },
  ],
  active: [
    { to: "completed", label: "Vehicle returned", primary: true, careful: true },
    { to: "confirmed", label: "Undo start", careful: true },
  ],
  completed: [{ to: "active", label: "Re-open hire", careful: true, managers: true }],
  cancelled: [{ to: "confirmed", label: "Re-open" }],
};

// All calendar maths happens in the business time zone, so the server and every
// browser draw exactly the same board (and bookings mean the same hours to everyone).
const toLocalInput = (date: Date | string | number) => toZonedInput(date);
const fmt = (d: Date | string | number, withTime = true) =>
  formatZoned(d, { day: "numeric", month: "short", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) });
const startOfDay = (t: number) => startOfZonedDay(t);
const HOUR = 60 * 60 * 1000;

type Draft = {
  vehicleId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  startAt: string;
  endAt: string;
  pickupLocation: string;
  dropoffLocation: string;
  withDriver: boolean;
  driverName: string;
  discount: string;
  paymentStatus: string;
  paid: string;
  status: string;
  notes: string;
};

function emptyDraft(vehicleId: number | undefined, now: number): Draft {
  // Tomorrow at 09:00, business time — then two days.
  const start = startOfDay(startOfDay(now) + DAY + 2 * HOUR) + 9 * HOUR;
  const end = start + 2 * DAY;
  return {
    vehicleId: vehicleId ? String(vehicleId) : "",
    customerId: "",
    customerName: "",
    customerPhone: "",
    customerEmail: "",
    startAt: toLocalInput(start),
    endAt: toLocalInput(end),
    pickupLocation: "",
    dropoffLocation: "",
    withDriver: false,
    driverName: "",
    discount: "",
    paymentStatus: "unpaid",
    paid: "",
    status: "confirmed",
    notes: "",
  };
}

type Quote = { days: number; dailyRateCents: number; driverCents: number; discountCents: number; totalCents: number; depositCents: number };

export function BookingsClient({ board, openForVehicle, serverNow }: { board: BookingsBoard; openForVehicle: number | null; serverNow: number }) {
  const currency = useCurrency();
  const { canManage } = useWorkspace();
  const toast = useToast();
  const [bookings, setBookings] = useState<BookingRow[]>(board.bookings);
  const vehicles = board.vehicles;
  const vehicleById = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);
  // The server's clock, sent with the page: the first render in the browser must match the HTML exactly.
  const [now] = useState(serverNow);
  const [windowStart, setWindowStart] = useState(() => startOfDay(now) - 2 * DAY);
  const [tab, setTab] = useState<"upcoming" | "active" | "request" | "history" | "all">("upcoming");
  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(Boolean(openForVehicle));
  const [editing, setEditing] = useState<BookingRow | null>(null);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(openForVehicle ?? undefined, serverNow));
  const [quote, setQuote] = useState<Quote | null>(null);
  const [availability, setAvailability] = useState<{ ok: boolean; message?: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [selected, setSelected] = useState<BookingRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [paymentFor, setPaymentFor] = useState<BookingRow | null>(null);
  const [payment, setPayment] = useState({ status: "deposit", paid: "" });
  const [deleting, setDeleting] = useState<BookingRow | null>(null);
  const [pending, setPending] = useState<{ booking: BookingRow; step: Step } | null>(null);
  const [invoiced] = useState(() => new Set(board.invoicedBookingIds));
  /** The steps this person may take on this booking right now. */
  const stepsFor = (b: BookingRow) =>
    NEXT_STEPS[b.status].filter((s) => (!s.managers || canManage) && !(s.to === "active" && b.status === "completed" && invoiced.has(b.id)));
  const scroller = useRef<HTMLDivElement>(null);

  /* ---------------- Headline numbers ---------------- */
  const stats = useMemo(() => {
    const today = startOfDay(now);
    const tomorrow = today + DAY;
    const monthStart = new Date(startOfZonedMonth(now));
    const live = bookings.filter((b) => b.status !== "cancelled");
    return {
      onHire: live.filter((b) => b.status === "active").length,
      pickups: live.filter((b) => ["confirmed", "request"].includes(b.status) && +new Date(b.startAt) >= today && +new Date(b.startAt) < tomorrow).length,
      returns: live.filter((b) => b.status === "active" && +new Date(b.endAt) < tomorrow).length,
      requests: bookings.filter((b) => b.status === "request").length,
      revenue: live.filter((b) => +new Date(b.startAt) >= monthStart.getTime() && +new Date(b.startAt) <= now).reduce((s, b) => s + b.totalCents, 0),
      outstanding: live
        .filter((b) => ["confirmed", "active", "completed"].includes(b.status))
        .reduce((s, b) => s + Math.max(0, b.totalCents - b.paidCents), 0),
    };
  }, [bookings, now]);

  /* ---------------- Live quote + clash check in the form ---------------- */
  useEffect(() => {
    if (!formOpen || !draft.vehicleId || !draft.startAt || !draft.endAt) return;
    const start = fromZonedInput(draft.startAt);
    const end = fromZonedInput(draft.endAt);
    if (!(end > start)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setChecking(true);
      try {
        const qs = new URLSearchParams({
          vehicleId: draft.vehicleId,
          start: start.toISOString(),
          end: end.toISOString(),
          withDriver: String(draft.withDriver),
          discount: draft.discount || "0",
          ...(editing ? { exclude: String(editing.id) } : {}),
        });
        const res = await fetch(`/api/bookings/availability?${qs}`, { signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error ?? "Could not check availability.");
        setQuote(data.quote);
        setAvailability(
          data.available
            ? { ok: true }
            : {
                ok: false,
                message:
                  data.vehicleStatus !== "available"
                    ? `This vehicle is ${data.vehicleStatus}.`
                    : `Clashes with ${data.conflicts.map((c: { reference: string }) => c.reference).join(", ")}.`,
              },
        );
      } catch (e) {
        if ((e as Error).name !== "AbortError") setAvailability({ ok: false, message: (e as Error).message });
      } finally {
        setChecking(false);
      }
    }, 280);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [formOpen, draft.vehicleId, draft.startAt, draft.endAt, draft.withDriver, draft.discount, editing]);

  /* ---------------- List ---------------- */
  const listed = useMemo(() => {
    const q = query.trim().toLowerCase();
    return bookings
      .filter((b) => {
        if (tab === "upcoming") return ["confirmed", "request"].includes(b.status) && +new Date(b.endAt) > now;
        if (tab === "active") return b.status === "active";
        if (tab === "request") return b.status === "request";
        if (tab === "history") return ["completed", "cancelled"].includes(b.status);
        return true;
      })
      .filter((b) => {
        if (!q) return true;
        const v = vehicleById.get(b.vehicleId);
        return [b.reference, b.customerName, b.customerPhone, v?.name, v?.plate].filter(Boolean).some((f) => String(f).toLowerCase().includes(q));
      })
      .sort((a, b) => (tab === "history" ? +new Date(b.startAt) - +new Date(a.startAt) : +new Date(a.startAt) - +new Date(b.startAt)));
  }, [bookings, tab, query, now, vehicleById]);

  /* ---------------- Actions ---------------- */
  function openCreate(vehicleId?: number) {
    setEditing(null);
    setDraft(emptyDraft(vehicleId, Date.now()));
    setQuote(null);
    setAvailability(null);
    setFormError(null);
    setFormOpen(true);
  }
  function openEdit(b: BookingRow) {
    setSelected(null);
    setEditing(b);
    setDraft({
      vehicleId: String(b.vehicleId),
      customerId: b.customerId ? String(b.customerId) : "",
      customerName: b.customerName,
      customerPhone: b.customerPhone ?? "",
      customerEmail: b.customerEmail ?? "",
      startAt: toLocalInput(b.startAt),
      endAt: toLocalInput(b.endAt),
      pickupLocation: b.pickupLocation ?? "",
      dropoffLocation: b.dropoffLocation ?? "",
      withDriver: b.withDriver,
      driverName: b.driverName ?? "",
      discount: centsToInput(b.discountCents),
      paymentStatus: b.paymentStatus,
      paid: centsToInput(b.paidCents),
      status: b.status,
      notes: b.notes ?? "",
    });
    setFormError(null);
    setFormOpen(true);
  }

  function upsert(row: BookingRow) {
    setBookings((list) => (list.some((b) => b.id === row.id) ? list.map((b) => (b.id === row.id ? row : b)) : [row, ...list]));
  }

  async function save() {
    setFormError(null);
    if (!draft.vehicleId) return setFormError("Choose a vehicle.");
    if (!draft.customerId && !draft.customerName.trim()) return setFormError("Enter the customer's name or pick a customer.");
    setSaving(true);
    try {
      const payload = {
        ...draft,
        startAt: fromZonedInput(draft.startAt).toISOString(),
        endAt: fromZonedInput(draft.endAt).toISOString(),
        customerId: draft.customerId || null,
      };
      if (editing) {
        const { status: _ignored, ...rest } = payload;
        void _ignored;
        const { booking } = await api<{ booking: BookingRow }>(`/api/bookings/${editing.id}`, { method: "PATCH", body: rest });
        upsert(booking);
        toast.push({ title: `${booking.reference} updated`, tone: "success" });
      } else {
        const { booking } = await api<{ booking: BookingRow }>("/api/bookings", { method: "POST", body: payload });
        upsert(booking);
        toast.push({ title: `Booked · ${booking.reference}`, description: `${vehicleById.get(booking.vehicleId)?.name} for ${booking.customerName}`, tone: "success" });
        setWindowStart(startOfDay(+new Date(booking.startAt)) - 2 * DAY);
      }
      setFormOpen(false);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Could not save the booking.");
    } finally {
      setSaving(false);
    }
  }

  function ask(b: BookingRow, step: Step) {
    if (step.careful) setPending({ booking: b, step });
    else void move(b, step.to);
  }

  function confirmText(b: BookingRow, step: Step) {
    const vehicle = vehicleById.get(b.vehicleId)?.name ?? "the vehicle";
    if (b.status === "active" && step.to === "completed") {
      return {
        title: `Mark the ${vehicle} as returned?`,
        message: `This ends ${b.customerName}'s hire (${b.reference}) now. ${
          b.shopCustomerId ? "They'll be asked to confirm the hire in their account, which sends them the invoice." : "You can then issue the invoice from Invoices."
        } Only press this once the vehicle is physically back. If it's a mistake, an owner or admin can re-open the hire before an invoice is issued.`,
        label: "Yes, the vehicle is back",
      };
    }
    if (b.status === "active" && step.to === "confirmed") {
      return {
        title: `Undo the start of ${b.reference}?`,
        message: `Use this only if the hire was started by mistake and the ${vehicle} hasn't left yet. The booking goes back to Confirmed${b.shopCustomerId ? " and the customer is told" : ""}.`,
        label: "Undo start",
      };
    }
    return {
      title: `Re-open ${b.reference}?`,
      message: `Use this if the return was recorded by mistake and ${b.customerName} still has the ${vehicle}. The hire goes back to On hire with the same dates and price${
        b.shopCustomerId ? ", and the customer is told" : ""
      }.`,
      label: "Re-open hire",
    };
  }

  async function move(b: BookingRow, to: string) {
    setBusy(`${b.id}:${to}`);
    try {
      const { booking } = await api<{ booking: BookingRow }>(`/api/bookings/${b.id}`, { method: "PATCH", body: { status: to } });
      upsert(booking);
      setSelected((s) => (s?.id === booking.id ? booking : s));
      toast.push({ title: `${booking.reference} · ${STATUS[booking.status].label}`, tone: "success" });
    } catch (e) {
      toast.push({ title: "Couldn't update the booking", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(null);
      setPending(null);
    }
  }

  async function savePayment() {
    if (!paymentFor) return;
    setBusy("payment");
    try {
      const { booking } = await api<{ booking: BookingRow }>(`/api/bookings/${paymentFor.id}`, {
        method: "PATCH",
        body: { paymentStatus: payment.status, paid: payment.paid },
      });
      upsert(booking);
      setSelected((s) => (s?.id === booking.id ? booking : s));
      setPaymentFor(null);
      toast.push({ title: "Payment recorded", tone: "success" });
    } catch (e) {
      toast.push({ title: "Couldn't record payment", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!deleting) return;
    try {
      await api(`/api/bookings/${deleting.id}`, { method: "DELETE" });
      setBookings((list) => list.filter((b) => b.id !== deleting.id));
      setSelected(null);
      toast.push({ title: "Booking deleted", tone: "success" });
    } catch (e) {
      toast.push({ title: "Can't delete", description: e instanceof Error ? e.message : undefined, tone: "error" });
    }
    setDeleting(null);
  }

  /* ---------------- Timeline ---------------- */
  const windowEnd = windowStart + WINDOW_DAYS * DAY;
  // Each column starts at a real midnight (a day can be 23 or 25 hours where clocks change).
  const days = Array.from({ length: WINDOW_DAYS }, (_, i) => startOfDay(windowStart + i * DAY + 3 * HOUR));
  const timelineVehicles = vehicles.filter((v) => v.status !== "retired");
  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const selectedVehicle: VehicleRow | undefined = vehicleById.get(Number(draft.vehicleId));
  const rangeInvalid = Boolean(draft.startAt && draft.endAt && !(fromZonedInput(draft.endAt).getTime() > fromZonedInput(draft.startAt).getTime()));
  const shownAvailability = rangeInvalid ? { ok: false, message: "The return must be after the pick-up." } : availability;
  const shownQuote = rangeInvalid ? null : quote;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Hire</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">Bookings</h1>
          <p className="mt-1.5 text-sm text-slate-500">Plan pick-ups and returns, confirm online requests and track payments.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/fleet" className={btn.outline}>
            Manage fleet
          </Link>
          <button type="button" className={btn.accent} onClick={() => openCreate()} disabled={!vehicles.length}>
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M10 4v12M4 10h12" strokeLinecap="round" />
            </svg>
            New booking
          </button>
        </div>
      </header>

      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {[
          { label: "On hire now", value: String(stats.onHire), sub: `${stats.returns} due back today`, accent: "from-emerald-400 to-teal-500" },
          { label: "Pick-ups today", value: String(stats.pickups), sub: "confirmed & requested", accent: "from-indigo-500 to-violet-500" },
          { label: "Requests to confirm", value: String(stats.requests), sub: "from your hire page", accent: "from-amber-400 to-orange-500", hot: stats.requests > 0 },
          { label: "Revenue this month", value: formatMoney(stats.revenue, currency), sub: "hires starting this month", accent: "from-sky-400 to-blue-500" },
          { label: "Outstanding", value: formatMoney(stats.outstanding, currency), sub: "still to collect", accent: "from-rose-400 to-pink-500" },
        ].map((s) => (
          <Card key={s.label} className={`glass-hover group overflow-hidden ${s.hot ? "ring-2 ring-amber-300/70" : ""}`}>
            <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${s.accent}`} />
            <p className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">{s.label}</p>
            <p className="mt-2 text-2xl font-black tracking-tight text-slate-900">
              <CountUp value={s.value} />
            </p>
            <p className="mt-1.5 text-xs text-slate-500">{s.sub}</p>
            {s.hot ? (
              <button type="button" onClick={() => setTab("request")} className="mt-2 text-xs font-semibold text-amber-700 underline">
                Review requests
              </button>
            ) : null}
          </Card>
        ))}
      </div>

      {/* Timeline */}
      <Card padded={false} className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/60 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-slate-900">Availability calendar</h2>
            <p className="text-xs text-slate-500">
              {fmt(new Date(windowStart), false)} – {fmt(new Date(windowEnd - DAY), false)} · click a bar to manage it
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button type="button" className={`${btn.outline} px-2.5 py-1.5`} onClick={() => setWindowStart((w) => w - 7 * DAY)} aria-label="Previous week">
              ←
            </button>
            <button type="button" className={`${btn.outline} py-1.5 text-xs`} onClick={() => setWindowStart(startOfDay(now) - 2 * DAY)}>
              Today
            </button>
            <button type="button" className={`${btn.outline} px-2.5 py-1.5`} onClick={() => setWindowStart((w) => w + 7 * DAY)} aria-label="Next week">
              →
            </button>
          </div>
        </div>
        {timelineVehicles.length === 0 ? (
          <EmptyState icon="🗓️" title="No vehicles yet" description="Add vehicles on the Fleet page to start taking bookings." />
        ) : (
          <div ref={scroller} className="overflow-x-auto">
            <div style={{ width: 210 + WINDOW_DAYS * DAY_PX }} className="relative">
              <div className="sticky top-0 z-10 flex border-b border-slate-200/70 bg-white/70 backdrop-blur">
                <div className="sticky left-0 z-20 w-[210px] shrink-0 bg-white/90 px-4 py-2 text-[11px] font-bold tracking-widest text-slate-400 uppercase backdrop-blur">
                  Vehicle
                </div>
                {days.map((d) => {
                  const date = zonedParts(d);
                  const isToday = d === startOfDay(now);
                  const weekend = date.weekday === 0 || date.weekday === 6;
                  return (
                    <div key={d} style={{ width: DAY_PX }} className={`shrink-0 py-1.5 text-center ${weekend ? "bg-slate-100/50" : ""}`}>
                      <p className={`text-[10px] font-semibold uppercase ${isToday ? "text-indigo-600" : "text-slate-400"}`}>{formatZoned(d, { weekday: "short" })}</p>
                      <p className={`mx-auto mt-0.5 flex size-6 items-center justify-center rounded-full text-xs font-bold ${isToday ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/40" : "text-slate-700"}`}>
                        {date.day}
                      </p>
                    </div>
                  );
                })}
              </div>
              <div className="rows-enter relative">
                {now >= windowStart && now < windowEnd ? (
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 z-[5] w-0.5 bg-indigo-500/70 shadow-[0_0_8px_rgb(99_102_241/0.8)]"
                    style={{ left: 210 + ((now - windowStart) / DAY) * DAY_PX }}
                  />
                ) : null}
                {timelineVehicles.map((v) => {
                  const rows = bookings.filter(
                    (b) => b.vehicleId === v.id && b.status !== "cancelled" && +new Date(b.endAt) > windowStart && +new Date(b.startAt) < windowEnd,
                  );
                  return (
                    <div key={v.id} className="group/row flex border-b border-slate-100/80 last:border-0 hover:bg-white/40">
                      <div className="sticky left-0 z-[6] flex w-[210px] shrink-0 items-center gap-2.5 bg-white/85 px-3 py-2 backdrop-blur">
                        <VehicleArt type={v.type} color={v.color} className="h-7 w-14 shrink-0" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-900">{v.name}</p>
                          <p className="font-mono text-[10px] text-slate-500">
                            {v.plate}
                            {v.status === "maintenance" ? " · maintenance" : ""}
                          </p>
                        </div>
                      </div>
                      <div className={`relative h-12 ${v.status === "maintenance" ? "bar-maintenance" : ""}`} style={{ width: WINDOW_DAYS * DAY_PX }}>
                        {days.map((d, i) => (
                          <button
                            key={d}
                            type="button"
                            aria-label={`Book ${v.name} on ${formatZoned(d, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}`}
                            onClick={() => {
                              if (v.status !== "available") return;
                              const start = d + 9 * HOUR;
                              setEditing(null);
                              setDraft({ ...emptyDraft(v.id, Date.now()), startAt: toLocalInput(start), endAt: toLocalInput(start + DAY) });
                              setFormError(null);
                              setFormOpen(true);
                            }}
                            className="absolute top-0 bottom-0 border-r border-slate-100/70 transition hover:bg-indigo-50/60"
                            style={{ left: i * DAY_PX, width: DAY_PX }}
                          />
                        ))}
                        {rows.map((b) => {
                          const s = Math.max(+new Date(b.startAt), windowStart);
                          const e = Math.min(+new Date(b.endAt), windowEnd);
                          const left = ((s - windowStart) / DAY) * DAY_PX;
                          const width = Math.max(18, ((e - s) / DAY) * DAY_PX - 3);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => setSelected(b)}
                              title={`${b.reference} · ${b.customerName}`}
                              className={`timeline-bar absolute top-1.5 bottom-1.5 z-[4] flex items-center gap-1 overflow-hidden rounded-lg px-2 text-left text-[11px] font-semibold shadow-sm ${STATUS[b.status].bar}`}
                              style={{ left: left + 1.5, width }}
                            >
                              {b.channel === "online" ? <span aria-hidden>🌐</span> : null}
                              <span className="truncate">{b.customerName}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
        <div className="flex flex-wrap items-center gap-4 border-t border-white/60 px-5 py-3 text-[11px] font-medium text-slate-500">
          {["request", "confirmed", "active", "completed"].map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className={`inline-block h-2.5 w-5 rounded ${STATUS[k].bar}`} />
              {STATUS[k].label}
            </span>
          ))}
          <span className="flex items-center gap-1.5">
            <span className="bar-maintenance inline-block h-2.5 w-5 rounded" />
            Maintenance
          </span>
          <span>🌐 booked online</span>
        </div>
      </Card>

      {/* List */}
      <Card padded={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/60 p-4">
          <div className="flex flex-wrap gap-1 rounded-xl bg-slate-900/5 p-1">
            {(
              [
                ["upcoming", "Upcoming"],
                ["active", "On hire"],
                ["request", `Requests${stats.requests ? ` (${stats.requests})` : ""}`],
                ["history", "History"],
                ["all", "All"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`press rounded-lg px-3 py-1.5 text-xs font-semibold transition ${tab === key ? "bg-white text-slate-900 shadow" : "text-slate-500 hover:text-slate-900"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <SearchInput value={query} onChange={setQuery} placeholder="Search reference, customer, plate…" className="w-full sm:w-72" />
        </div>
        {listed.length === 0 ? (
          <EmptyState icon="📋" title="Nothing here" description="No bookings match this view." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] font-bold tracking-widest text-slate-400 uppercase">
                  <th className="px-5 py-3">Booking</th>
                  <th className="px-3 py-3">Vehicle</th>
                  <th className="px-3 py-3">Customer</th>
                  <th className="px-3 py-3">When</th>
                  <th className="px-3 py-3 text-right">Total</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Next step</th>
                </tr>
              </thead>
              <tbody className="rows-enter divide-y divide-slate-100/80">
                {listed.slice(0, 120).map((b) => {
                  const v = vehicleById.get(b.vehicleId);
                  return (
                    <tr key={b.id} className="cursor-pointer transition hover:bg-white/50" onClick={() => setSelected(b)}>
                      <td className="px-5 py-3">
                        <p className="font-mono text-xs font-bold text-slate-900">{b.reference}</p>
                        <p className="text-[11px] text-slate-400">{b.channel === "online" ? "🌐 Online request" : "Desk"}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-slate-900">{v?.name ?? "—"}</p>
                        <p className="font-mono text-[11px] text-slate-500">{v?.plate}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-slate-900">{b.customerName}</p>
                        <p className="text-[11px] text-slate-500">{b.customerPhone}</p>
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600">
                        {fmt(b.startAt)} → {fmt(b.endAt)}
                        <p className="text-[11px] text-slate-400">
                          {b.days} day{b.days === 1 ? "" : "s"}
                          {b.withDriver ? " · with driver" : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <p className="font-bold text-slate-900">{formatMoney(b.totalCents, currency)}</p>
                        <Badge tone={PAYMENT[b.paymentStatus]?.tone ?? "slate"}>{PAYMENT[b.paymentStatus]?.label ?? b.paymentStatus}</Badge>
                      </td>
                      <td className="px-3 py-3">
                        <Badge tone={STATUS[b.status].tone}>{STATUS[b.status].label}</Badge>
                      </td>
                      <td className="px-5 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        {b.status === "active" ? (
                          // Ending a hire is never a one-click action from the list.
                          <button type="button" onClick={() => setSelected(b)} className={`${btn.outline} px-2.5 py-1 text-xs`}>
                            Manage
                          </button>
                        ) : null}
                        {stepsFor(b).filter((s) => !s.careful).slice(0, 1).map((step) => (
                          <button
                            key={step.to}
                            type="button"
                            disabled={busy === `${b.id}:${step.to}`}
                            onClick={() => ask(b, step)}
                            className={step.primary ? `${btn.accent} px-2.5 py-1 text-xs` : `${btn.outline} px-2.5 py-1 text-xs`}
                          >
                            {busy === `${b.id}:${step.to}` ? <Spinner className="size-3" /> : null}
                            {step.label}
                          </button>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Booking detail */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `${selected.reference} · ${selected.customerName}` : ""}
        description={selected ? `${vehicleById.get(selected.vehicleId)?.name ?? ""} · ${STATUS[selected.status].label}` : undefined}
        width="max-w-xl"
        footer={
          selected ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1">
                {selected.status !== "completed" ? (
                  <button type="button" className={btn.ghost} onClick={() => openEdit(selected)}>
                    Edit
                  </button>
                ) : null}
                <button
                  type="button"
                  className={btn.ghost}
                  onClick={() => {
                    setPaymentFor(selected);
                    setPayment({ status: selected.paymentStatus === "unpaid" ? "deposit" : selected.paymentStatus, paid: centsToInput(selected.paidCents || selected.depositCents) });
                  }}
                >
                  Payment
                </button>
                {canManage && !["active", "completed"].includes(selected.status) ? (
                  <button type="button" className={btn.tinyDanger} onClick={() => setDeleting(selected)}>
                    Delete
                  </button>
                ) : null}
              </div>
              <div className="flex gap-2">
                {stepsFor(selected).map((step) => (
                  <button
                    key={step.to}
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => ask(selected, step)}
                    className={step.primary ? btn.accent : btn.outline}
                  >
                    {busy === `${selected.id}:${step.to}` ? <Spinner /> : null}
                    {step.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-4">
            <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-br from-indigo-50 to-violet-50 p-3 ring-1 ring-white">
              <VehicleArt type={vehicleById.get(selected.vehicleId)?.type ?? "car"} color={vehicleById.get(selected.vehicleId)?.color} className="h-16 w-32 shrink-0" />
              <div className="text-sm">
                <p className="font-bold text-slate-900">{vehicleById.get(selected.vehicleId)?.name}</p>
                <p className="font-mono text-xs text-slate-500">{vehicleById.get(selected.vehicleId)?.plate}</p>
                <div className="mt-1 flex gap-1.5">
                  <Badge tone={STATUS[selected.status].tone}>{STATUS[selected.status].label}</Badge>
                  <Badge tone={PAYMENT[selected.paymentStatus]?.tone ?? "slate"}>{PAYMENT[selected.paymentStatus]?.label}</Badge>
                  {selected.channel === "online" ? <Badge tone="sky">Online</Badge> : null}
                </div>
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
              {[
                ["Pick-up", `${fmt(selected.startAt)}${selected.pickupLocation ? ` · ${selected.pickupLocation}` : ""}`],
                ["Return", `${fmt(selected.endAt)}${selected.dropoffLocation ? ` · ${selected.dropoffLocation}` : ""}`],
                ["Customer", `${selected.customerName}${selected.customerPhone ? ` · ${selected.customerPhone}` : ""}`],
                ["Email", selected.customerEmail ?? "—"],
                ["Driver", selected.withDriver ? selected.driverName || "Requested" : "Self-drive"],
                ["Days", String(selected.days)],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">{k}</dt>
                  <dd className="mt-0.5 text-slate-900">{v}</dd>
                </div>
              ))}
            </dl>
            <div className="rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-200">
              <div className="flex justify-between"><span className="text-slate-500">{selected.days} × {formatMoney(selected.dailyRateCents, currency)}</span><span>{formatMoney(selected.days * selected.dailyRateCents, currency)}</span></div>
              {selected.driverCents ? <div className="flex justify-between"><span className="text-slate-500">Driver</span><span>{formatMoney(selected.driverCents, currency)}</span></div> : null}
              {selected.discountCents ? <div className="flex justify-between"><span className="text-slate-500">Discount</span><span className="text-rose-600">−{formatMoney(selected.discountCents, currency)}</span></div> : null}
              <div className="mt-1.5 flex justify-between border-t border-slate-200 pt-1.5 font-bold"><span>Total</span><span>{formatMoney(selected.totalCents, currency)}</span></div>
              <div className="flex justify-between text-xs text-slate-500"><span>Paid so far</span><span>{formatMoney(selected.paidCents, currency)}</span></div>
              {selected.depositCents ? <div className="flex justify-between text-xs text-slate-500"><span>Security deposit</span><span>{formatMoney(selected.depositCents, currency)}</span></div> : null}
            </div>
            {selected.notes ? <p className="rounded-xl bg-amber-50/80 p-3 text-sm text-amber-900 ring-1 ring-amber-200">{selected.notes}</p> : null}
          </div>
        ) : null}
      </Modal>

      {/* Create / edit */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editing ? `Edit ${editing.reference}` : "New booking"}
        description="Availability and price update as you type."
        width="max-w-2xl"
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setFormOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={btn.accent} onClick={save} disabled={saving || shownAvailability?.ok === false}>
              {saving ? <Spinner /> : null}
              {editing ? "Save changes" : "Confirm booking"}
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Vehicle" className="sm:col-span-2">
            <select className={inputClass} value={draft.vehicleId} onChange={set("vehicleId")}>
              <option value="">Choose a vehicle…</option>
              {vehicles
                .filter((v) => v.status === "available" || String(v.id) === draft.vehicleId)
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.plate} · {VEHICLE_TYPE_LABELS[v.type]} · {formatMoney(v.dailyRateCents, currency)}/day
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Pick-up">
            <input type="datetime-local" className={inputClass} value={draft.startAt} onChange={set("startAt")} />
          </Field>
          <Field label="Return">
            <input type="datetime-local" className={inputClass} value={draft.endAt} onChange={set("endAt")} />
          </Field>

          <div
            className={`sm:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 ring-1 transition-colors ${
              shownAvailability?.ok === false ? "bg-rose-50/80 ring-rose-200" : shownAvailability?.ok ? "bg-emerald-50/80 ring-emerald-200" : "bg-white/60 ring-slate-200"
            }`}
          >
            <div className="flex items-center gap-3">
              {selectedVehicle ? <VehicleArt type={selectedVehicle.type} color={selectedVehicle.color} className="h-12 w-24" /> : null}
              <div className="text-sm">
                <p className={`font-semibold ${shownAvailability?.ok === false ? "text-rose-700" : shownAvailability?.ok ? "text-emerald-700" : "text-slate-600"}`}>
                  {checking ? "Checking availability…" : !draft.vehicleId ? "Choose a vehicle" : shownAvailability?.ok ? "✓ Available for these dates" : shownAvailability?.message ?? " "}
                </p>
                {shownQuote ? (
                  <p className="text-xs text-slate-500">
                    {shownQuote.days} day{shownQuote.days === 1 ? "" : "s"} × {formatMoney(shownQuote.dailyRateCents, currency)}
                    {shownQuote.driverCents ? ` + driver ${formatMoney(shownQuote.driverCents, currency)}` : ""}
                    {shownQuote.discountCents ? ` − ${formatMoney(shownQuote.discountCents, currency)}` : ""}
                    {shownQuote.depositCents ? ` · deposit ${formatMoney(shownQuote.depositCents, currency)}` : ""}
                  </p>
                ) : null}
              </div>
            </div>
            <p className="text-2xl font-black tracking-tight text-slate-900">{shownQuote ? formatMoney(shownQuote.totalCents, currency) : "—"}</p>
          </div>

          <Field label="Existing customer" hint="optional">
            <select
              className={inputClass}
              value={draft.customerId}
              onChange={(e) => {
                const c = board.customers.find((x) => String(x.id) === e.target.value);
                setDraft((d) => ({
                  ...d,
                  customerId: e.target.value,
                  customerName: c?.name ?? d.customerName,
                  customerPhone: c?.phone ?? d.customerPhone,
                  customerEmail: c?.email ?? d.customerEmail,
                }));
              }}
            >
              <option value="">Walk-in / new customer</option>
              {board.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Customer name">
            <input className={inputClass} value={draft.customerName} onChange={set("customerName")} placeholder="Full name or company" />
          </Field>
          <Field label="Phone">
            <input className={inputClass} value={draft.customerPhone} onChange={set("customerPhone")} placeholder="+250 7…" />
          </Field>
          <Field label="Email" hint="optional">
            <input className={inputClass} value={draft.customerEmail} onChange={set("customerEmail")} />
          </Field>
          <Field label="Pick-up location">
            <input className={inputClass} value={draft.pickupLocation} onChange={set("pickupLocation")} placeholder="Office, airport, hotel…" />
          </Field>
          <Field label="Return location">
            <input className={inputClass} value={draft.dropoffLocation} onChange={set("dropoffLocation")} />
          </Field>
          <label className="flex items-center gap-3 rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-200">
            <input type="checkbox" className="size-4 accent-indigo-600" checked={draft.withDriver} onChange={(e) => setDraft((d) => ({ ...d, withDriver: e.target.checked }))} />
            <span className="font-semibold text-slate-900">With driver</span>
          </label>
          <Field label="Driver name" hint={draft.withDriver ? "" : "self-drive"}>
            <input className={inputClass} value={draft.driverName} onChange={set("driverName")} disabled={!draft.withDriver} />
          </Field>
          <Field label="Discount" hint={currency}>
            <input className={inputClass} inputMode="decimal" value={draft.discount} onChange={set("discount")} placeholder="0.00" />
          </Field>
          {!editing ? (
            <Field label="Payment">
              <select className={inputClass} value={draft.paymentStatus} onChange={set("paymentStatus")}>
                <option value="unpaid">Not paid yet</option>
                <option value="deposit">Deposit received</option>
                <option value="paid">Paid in full</option>
              </select>
            </Field>
          ) : null}
          {!editing && draft.paymentStatus !== "unpaid" ? (
            <Field label="Amount received">
              <input className={inputClass} inputMode="decimal" value={draft.paid} onChange={set("paid")} placeholder={quote ? centsToInput(draft.paymentStatus === "paid" ? quote.totalCents : quote.depositCents) : "0.00"} />
            </Field>
          ) : null}
          <Field label="Notes" className="sm:col-span-2">
            <textarea className={`${inputClass} min-h-16`} value={draft.notes} onChange={set("notes")} placeholder="Flight number, route, fuel policy…" />
          </Field>
        </div>
        {formError ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{formError}</p> : null}
      </Modal>

      <Modal
        open={Boolean(paymentFor)}
        onClose={() => setPaymentFor(null)}
        title={`Payment · ${paymentFor?.reference ?? ""}`}
        description={paymentFor ? `Total ${formatMoney(paymentFor.totalCents, currency)}` : undefined}
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setPaymentFor(null)}>
              Cancel
            </button>
            <button type="button" className={btn.accent} onClick={savePayment} disabled={busy === "payment"}>
              {busy === "payment" ? <Spinner /> : null}
              Save payment
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Status">
            <select className={inputClass} value={payment.status} onChange={(e) => setPayment((p) => ({ ...p, status: e.target.value }))}>
              <option value="unpaid">Unpaid</option>
              <option value="deposit">Deposit received</option>
              <option value="paid">Paid in full</option>
              <option value="refunded">Refunded</option>
            </select>
          </Field>
          <Field label="Amount received" hint={currency}>
            <input className={inputClass} inputMode="decimal" value={payment.paid} onChange={(e) => setPayment((p) => ({ ...p, paid: e.target.value }))} />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(pending)}
        tone="primary"
        title={pending ? confirmText(pending.booking, pending.step).title : ""}
        message={pending ? confirmText(pending.booking, pending.step).message : ""}
        confirmLabel={pending ? confirmText(pending.booking, pending.step).label : ""}
        busy={Boolean(pending && busy === `${pending.booking.id}:${pending.step.to}`)}
        onCancel={() => setPending(null)}
        onConfirm={() => pending && move(pending.booking, pending.step.to)}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Delete ${deleting?.reference ?? "booking"}?`}
        message="This removes the booking completely. To keep a record, cancel it instead."
        confirmLabel="Delete"
        onCancel={() => setDeleting(null)}
        onConfirm={remove}
      />
    </div>
  );
}
