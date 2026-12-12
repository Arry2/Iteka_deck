"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { FleetVehicle } from "@/lib/fleet-queries";
import { api } from "@/lib/client";
import { centsToInput, formatDate, formatMoney, formatNumber, toZonedInput, zonedDateFromToday } from "@/lib/format";
import { Badge, btn, Card, ConfirmDialog, EmptyState, Field, inputClass, Modal, SearchInput, Spinner, useToast } from "@/components/ui";
import { useCan, useCurrency } from "@/components/currency";
import { ImageUploader, type UploadedImage } from "@/components/image-uploader";
import { CountUp } from "@/components/count-up";
import { VEHICLE_TYPE_LABELS, VehicleArt } from "@/components/vehicle-art";
import { AiWriteButton } from "@/components/ai-writer";

type Draft = {
  name: string;
  type: string;
  plate: string;
  make: string;
  model: string;
  year: string;
  seats: string;
  capacityKg: string;
  transmission: string;
  fuel: string;
  color: string;
  dailyRate: string;
  driverDaily: string;
  deposit: string;
  status: string;
  shopPublished: boolean;
  description: string;
  notes: string;
  saleDailyRate: string;
  saleEndsAt: string;
};

const EMPTY: Draft = {
  name: "",
  type: "car",
  plate: "",
  make: "",
  model: "",
  year: "",
  seats: "",
  capacityKg: "",
  transmission: "Automatic",
  fuel: "Petrol",
  color: "White",
  dailyRate: "",
  driverDaily: "",
  deposit: "",
  status: "available",
  shopPublished: true,
  description: "",
  notes: "",
  saleDailyRate: "",
  saleEndsAt: "",
};

const TYPES = Object.entries(VEHICLE_TYPE_LABELS);

function statusOf(v: FleetVehicle): { label: string; tone: "emerald" | "indigo" | "amber" | "slate" | "rose" } {
  if (v.status === "maintenance") return { label: "In maintenance", tone: "amber" };
  if (v.status === "retired") return { label: "Retired", tone: "slate" };
  if (v.current) return { label: v.current.status === "active" ? `On hire · back ${formatDate(v.current.endAt)}` : `Booked until ${formatDate(v.current.endAt)}`, tone: "indigo" };
  return { label: "Available now", tone: "emerald" };
}

export function FleetClient({
  initialVehicles,
  vehicleLimit,
  initialPhotos = {},
}: {
  initialVehicles: FleetVehicle[];
  vehicleLimit: number;
  initialPhotos?: Record<number, UploadedImage[]>;
}) {
  const [photos, setPhotos] = useState<Record<number, UploadedImage[]>>(initialPhotos);
  const currency = useCurrency();
  const canManage = useCan("fleet.write");
  const canBook = useCan("bookings.write");
  const router = useRouter();
  const toast = useToast();
  const [vehicles, setVehicles] = useState(initialVehicles);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FleetVehicle | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<FleetVehicle | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vehicles.filter(
      (v) =>
        (type === "all" || v.type === type) &&
        (!q || [v.name, v.plate, v.make, v.model].filter(Boolean).some((f) => String(f).toLowerCase().includes(q))),
    );
  }, [vehicles, query, type]);

  const stats = useMemo(() => {
    const active = vehicles.filter((v) => v.status !== "retired");
    return {
      total: active.length,
      onHire: active.filter((v) => v.current).length,
      available: active.filter((v) => v.status === "available" && !v.current).length,
      maintenance: active.filter((v) => v.status === "maintenance").length,
      utilisation: active.length ? Math.round(active.reduce((s, v) => s + v.utilisation, 0) / active.length) : 0,
      revenue: vehicles.reduce((s, v) => s + v.monthRevenueCents, 0),
    };
  }, [vehicles]);

  const typesInUse = useMemo(() => TYPES.filter(([key]) => vehicles.some((v) => v.type === key)), [vehicles]);

  function openCreate() {
    setEditing(null);
    setDraft(EMPTY);
    setError(null);
    setOpen(true);
  }
  function openEdit(v: FleetVehicle) {
    setEditing(v);
    setDraft({
      name: v.name,
      type: v.type,
      plate: v.plate,
      make: v.make ?? "",
      model: v.model ?? "",
      year: v.year ? String(v.year) : "",
      seats: v.seats ? String(v.seats) : "",
      capacityKg: v.capacityKg ? String(v.capacityKg) : "",
      transmission: v.transmission ?? "",
      fuel: v.fuel ?? "",
      color: v.color ?? "",
      dailyRate: centsToInput(v.dailyRateCents),
      driverDaily: centsToInput(v.driverDailyCents),
      deposit: centsToInput(v.depositCents),
      status: v.status,
      shopPublished: v.shopPublished,
      description: v.description ?? "",
      notes: v.notes ?? "",
      saleDailyRate: v.saleDailyRateCents ? centsToInput(v.saleDailyRateCents) : "",
      saleEndsAt: v.saleEndsAt ? toZonedInput(v.saleEndsAt).slice(0, 10) : "",
    });
    setError(null);
    setOpen(true);
  }

  async function save() {
    if (!draft.name.trim() || !draft.plate.trim()) {
      setError("Name and plate are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      if (editing) {
        const { vehicle } = await api<{ vehicle: FleetVehicle }>(`/api/vehicles/${editing.id}`, { method: "PATCH", body: draft });
        setVehicles((list) => list.map((v) => (v.id === editing.id ? { ...v, ...vehicle } : v)));
        toast.push({ title: "Vehicle updated", tone: "success" });
      } else {
        const { vehicle } = await api<{ vehicle: FleetVehicle }>("/api/vehicles", { method: "POST", body: draft });
        const added = { ...vehicle, current: null, next: null, utilisation: 0, monthRevenueCents: 0 };
        setVehicles((list) => [...list, added]);
        toast.push({ title: `${vehicle.name} added — now add some photos`, tone: "success" });
        // Stay open in edit mode so photos can be added straight away.
        setEditing(added);
        router.refresh();
        return;
      }
      setOpen(false);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    try {
      await api(`/api/vehicles/${deleting.id}`, { method: "DELETE" });
      setVehicles((list) => list.filter((v) => v.id !== deleting.id));
      toast.push({ title: "Vehicle deleted", tone: "success" });
    } catch (e) {
      toast.push({ title: "Can't delete", description: e instanceof Error ? e.message : undefined, tone: "error" });
    }
    setDeleting(null);
  }

  const set = (key: keyof Draft) => (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value }));
  const atLimit = vehicles.length >= vehicleLimit;

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">Fleet</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            Cars, vans, trucks and equipment you hire out. {vehicleLimit < 100000 ? `${vehicles.length} of ${vehicleLimit} on your plan.` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/dashboard/bookings" className={btn.outline}>
            Bookings calendar
          </Link>
          {canManage ? (
            atLimit ? (
              <Link href="/dashboard/subscription" className={btn.primary}>
                Upgrade to add more
              </Link>
            ) : (
              <button type="button" className={btn.primary} onClick={openCreate}>
                <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <path d="M10 4v12M4 10h12" strokeLinecap="round" />
                </svg>
                Add vehicle
              </button>
            )
          ) : null}
        </div>
      </header>

      <div className="stat-strip grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Vehicles", value: String(stats.total), sub: `${stats.available} available now`, accent: "from-indigo-500 to-violet-500" },
          { label: "On hire now", value: String(stats.onHire), sub: `${stats.maintenance} in maintenance`, accent: "from-emerald-400 to-teal-500" },
          { label: "Utilisation (30 days)", value: `${stats.utilisation}%`, sub: "time on hire", accent: "from-sky-400 to-blue-500" },
          { label: "Hire revenue this month", value: formatMoney(stats.revenue, currency), sub: "bookings starting this month", accent: "from-amber-400 to-orange-500" },
        ].map((s) => (
          <Card key={s.label} className="glass-hover group overflow-hidden">
            <div className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${s.accent}`} />
            <p className="text-xs font-medium text-slate-400">{s.label}</p>
            <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">
              <CountUp value={s.value} />
            </p>
            <p className="mt-1.5 text-xs text-slate-500">{s.sub}</p>
          </Card>
        ))}
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-3 border-b border-white/60 p-4">
          <SearchInput value={query} onChange={setQuery} placeholder="Search name, plate, make…" className="w-full sm:w-72" />
          <div className="flex flex-wrap gap-1.5">
            {[["all", "All"], ...typesInUse].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setType(key)}
                className={`press rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  type === key ? "bg-slate-900 text-white shadow" : "bg-white/60 text-slate-600 ring-1 ring-slate-200 hover:bg-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon="🚚"
            title={vehicles.length ? "No vehicles match" : "No vehicles yet"}
            description={vehicles.length ? "Try another search or type." : "Add the cars, vans, trucks or equipment you hire out."}
          />
        ) : (
          <div className="grid gap-4 p-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((v) => {
              const status = statusOf(v);
              return (
                <div key={v.id} data-reveal className="glass glass-hover group flex flex-col overflow-hidden rounded-xl">
                  <div className="relative h-36 overflow-hidden bg-indigo-50">
                    <div className="absolute -right-8 -bottom-10 size-40 rounded-full bg-indigo-200/40 blur-2xl" aria-hidden />
                    {photos[v.id]?.[0] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={photos[v.id][0].url} alt={v.name} loading="lazy" className="absolute inset-0 size-full object-cover transition-transform duration-700 ease-out group-hover:scale-105" />
                    ) : (
                      <VehicleArt
                        type={v.type}
                        color={v.color}
                        className="absolute inset-x-4 bottom-2 h-28 w-[calc(100%-2rem)] transition-transform duration-500 ease-out group-hover:translate-x-2 group-hover:scale-[1.03]"
                      />
                    )}
                    {photos[v.id]?.length ? (
                      <span className="absolute bottom-2 left-3 rounded-md bg-slate-900/70 px-1.5 py-0.5 text-xs font-medium text-white">{photos[v.id].length} photos</span>
                    ) : null}
                    <span className="absolute top-3 left-3 rounded-md bg-slate-900/85 px-2 py-0.5 tabular-nums text-[11px] font-semibold text-white shadow">{v.plate}</span>
                    <span className="absolute top-3 right-3">
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900">{v.name}</p>
                        <p className="text-xs text-slate-500">
                          {VEHICLE_TYPE_LABELS[v.type] ?? v.type}
                          {v.year ? ` · ${v.year}` : ""}
                          {v.color ? ` · ${v.color}` : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-slate-900">{formatMoney(v.dailyRateCents, currency)}</p>
                        <p className="text-[11px] text-slate-500">per day</p>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] font-medium text-slate-600">
                      {v.seats ? <span className="rounded-md bg-white/70 px-2 py-0.5 ring-1 ring-slate-200">{v.seats} seats</span> : null}
                      {v.capacityKg ? <span className="rounded-md bg-white/70 px-2 py-0.5 ring-1 ring-slate-200">{formatNumber(v.capacityKg / 1000)} t payload</span> : null}
                      {v.transmission ? <span className="rounded-md bg-white/70 px-2 py-0.5 ring-1 ring-slate-200">{v.transmission}</span> : null}
                      {v.fuel ? <span className="rounded-md bg-white/70 px-2 py-0.5 ring-1 ring-slate-200">{v.fuel}</span> : null}
                      {v.driverDailyCents > 0 ? (
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-indigo-700 ring-1 ring-indigo-200">Driver +{formatMoney(v.driverDailyCents, currency)}</span>
                      ) : null}
                    </div>
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
                        <span>Utilisation · 30 days</span>
                        <span className="text-slate-900">{v.utilisation}%</span>
                      </div>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200/70">
                        <div className="route-bar h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.min(100, v.utilisation)}%` }} />
                      </div>
                    </div>
                    <p className="mt-3 min-h-[1rem] text-xs text-slate-500">
                      {v.current
                        ? `${v.current.customerName} · ${v.current.reference}`
                        : v.next
                          ? `Next: ${v.next.customerName} on ${formatDate(v.next.startAt)}`
                          : v.notes ?? "No upcoming bookings"}
                    </p>
                    <div className="mt-auto flex items-center gap-1 pt-4">
                      {v.status === "available" && canBook ? (
                        <Link href={`/dashboard/bookings?new=${v.id}`} className={`${btn.primary} flex-1 py-1.5 text-xs`}>
                          Book
                        </Link>
                      ) : null}
                      {canManage ? (
                        <>
                          <button type="button" className={`${btn.outline} py-1.5 text-xs`} onClick={() => openEdit(v)}>
                            Edit
                          </button>
                          <button type="button" className={btn.tinyDanger} onClick={() => setDeleting(v)}>
                            Delete
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? `Edit ${editing.name}` : "Add a vehicle"}
        description="Rates are per day. A started day counts as a full day."
        width="max-w-2xl"
        footer={
          <>
            <button type="button" className={btn.outline} onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="button" className={btn.primary} onClick={save} disabled={saving}>
              {saving ? <Spinner /> : null}
              {editing ? "Save changes" : "Add vehicle"}
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2 flex items-center gap-4 rounded-xl bg-indigo-50 p-3 ring-1 ring-white">
            <VehicleArt type={draft.type} color={draft.color} className="h-20 w-40 shrink-0" />
            <p className="text-xs text-slate-500">This is how the vehicle appears on your fleet board and on your public hire page.</p>
          </div>
          <Field label="Name">
            <input className={inputClass} value={draft.name} onChange={set("name")} placeholder="Toyota Hilux Double Cab" />
          </Field>
          <Field label="Plate / ID">
            <input className={`${inputClass} tabular-nums`} value={draft.plate} onChange={set("plate")} placeholder="RAC 123 A" />
          </Field>
          <Field label="Type">
            <select className={inputClass} value={draft.type} onChange={set("type")}>
              {TYPES.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Status">
            <select className={inputClass} value={draft.status} onChange={set("status")}>
              <option value="available">Available for hire</option>
              <option value="maintenance">In maintenance</option>
              <option value="retired">Retired</option>
            </select>
          </Field>
          <div className="grid grid-cols-3 gap-3 sm:col-span-2">
            <Field label="Make">
              <input className={inputClass} value={draft.make} onChange={set("make")} placeholder="Toyota" />
            </Field>
            <Field label="Model">
              <input className={inputClass} value={draft.model} onChange={set("model")} placeholder="Hilux" />
            </Field>
            <Field label="Year">
              <input className={inputClass} inputMode="numeric" value={draft.year} onChange={set("year")} placeholder="2021" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:col-span-2 sm:grid-cols-4">
            <Field label="Seats">
              <input className={inputClass} inputMode="numeric" value={draft.seats} onChange={set("seats")} />
            </Field>
            <Field label="Payload (kg)">
              <input className={inputClass} inputMode="numeric" value={draft.capacityKg} onChange={set("capacityKg")} />
            </Field>
            <Field label="Gearbox">
              <select className={inputClass} value={draft.transmission} onChange={set("transmission")}>
                <option>Automatic</option>
                <option>Manual</option>
                <option value="">—</option>
              </select>
            </Field>
            <Field label="Fuel">
              <select className={inputClass} value={draft.fuel} onChange={set("fuel")}>
                <option>Petrol</option>
                <option>Diesel</option>
                <option>Hybrid</option>
                <option>Electric</option>
                <option value="">—</option>
              </select>
            </Field>
          </div>
          <Field label="Colour">
            <input className={inputClass} value={draft.color} onChange={set("color")} placeholder="White" list="vehicle-colours" />
            <datalist id="vehicle-colours">
              {["White", "Black", "Silver", "Grey", "Blue", "Red", "Green", "Yellow", "Orange", "Bronze"].map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Daily rate" hint={currency}>
            <input className={inputClass} inputMode="decimal" value={draft.dailyRate} onChange={set("dailyRate")} placeholder="0.00" />
          </Field>
          <Field label="Driver per day" hint="0 = no driver option">
            <input className={inputClass} inputMode="decimal" value={draft.driverDaily} onChange={set("driverDaily")} placeholder="0.00" />
          </Field>
          <Field label="Security deposit">
            <input className={inputClass} inputMode="decimal" value={draft.deposit} onChange={set("deposit")} placeholder="0.00" />
          </Field>
          <label className="flex items-center gap-3 rounded-xl bg-white/60 p-3 text-sm ring-1 ring-slate-200 sm:col-span-2">
            <input type="checkbox" className="size-4 accent-indigo-600" checked={draft.shopPublished} onChange={(e) => setDraft((d) => ({ ...d, shopPublished: e.target.checked }))} />
            <span>
              <span className="font-semibold text-slate-900">Offer on my public hire page</span>
              <span className="block text-xs text-slate-500">Customers can request it online when vehicle hire is switched on under Online shop.</span>
            </span>
          </label>
          <Field label="Online offer per day" hint="optional — struck-through regular rate online">
            <input className={inputClass} inputMode="decimal" value={draft.saleDailyRate} onChange={set("saleDailyRate")} placeholder="0.00" />
          </Field>
          <Field label="Offer ends" hint="optional">
            <input type="date" className={inputClass} min={zonedDateFromToday()} value={draft.saleEndsAt} onChange={set("saleEndsAt")} />
          </Field>
          <div className="sm:col-span-2">
            <p className="mb-1.5 text-xs font-semibold text-slate-700">Photos</p>
            {editing ? (
              <ImageUploader
                key={editing.id}
                ownerType="vehicle"
                ownerId={editing.id}
                initial={photos[editing.id] ?? []}
                onChange={(images) => setPhotos((all) => ({ ...all, [editing.id]: images }))}
              />
            ) : (
              <p className="rounded-xl border-2 border-dashed border-slate-200 p-3 text-xs text-slate-500">Save the vehicle first — then add up to 6 photos.</p>
            )}
          </div>
          <Field label="Description" className="sm:col-span-2" hint="Shown to customers on your booking website">
            <textarea
              className={`${inputClass} min-h-20`}
              value={draft.description}
              onChange={set("description")}
              maxLength={2000}
              placeholder="Comfortable, fuel-efficient, ideal for airport runs and family trips…"
            />
            <AiWriteButton
              kind="vehicle"
              id={editing?.id}
              context={() => ({
                name: draft.name,
                details: [
                  VEHICLE_TYPE_LABELS[draft.type as keyof typeof VEHICLE_TYPE_LABELS] ?? draft.type,
                  [draft.make, draft.model, draft.year].filter(Boolean).join(" "),
                  draft.seats ? `${draft.seats} seats` : "",
                  draft.capacityKg ? `${draft.capacityKg} kg payload` : "",
                  draft.transmission,
                  draft.fuel,
                  draft.color,
                  Number(draft.driverDaily) > 0 ? "driver available" : "",
                  draft.description,
                ]
                  .filter(Boolean)
                  .join(", "),
              })}
              onText={(text) => setDraft((d) => ({ ...d, description: text }))}
            />
          </Field>
          <Field label="Notes" className="sm:col-span-2" hint="Only your team sees these">
            <textarea className={`${inputClass} min-h-20`} value={draft.notes} onChange={set("notes")} placeholder="Service history, GPS tracker ID…" />
          </Field>
        </div>
        {error ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p> : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleting)}
        title={`Delete ${deleting?.name ?? "vehicle"}?`}
        message="Vehicles with bookings can't be deleted — set them to Retired instead."
        confirmLabel="Delete"
        onCancel={() => setDeleting(null)}
        onConfirm={remove}
      />
    </div>
  );
}
