import Link from "next/link";
import { redirect } from "next/navigation";
import { CountUp } from "@/components/count-up";
import { getPageSession } from "@/lib/page-session";
import { getDashboardData, getPlanUsage } from "@/lib/queries";
import { formatDate, formatMoney, statusTone, titleize } from "@/lib/format";
import { PLANS } from "@/lib/plans";
import { Badge, Card, EmptyState, SectionHeader } from "@/components/ui";
import { btn } from "@/components/styles";
import { ProgressBar, RevenueChart } from "@/components/charts";

export const dynamic = "force-dynamic";

function Delta({ value }: { value: number }) {
  const positive = value >= 0;
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-semibold ${
        positive ? "text-emerald-600" : "text-rose-600"
      }`}
    >
      <svg viewBox="0 0 12 12" className={`size-3 ${positive ? "" : "rotate-180"}`} fill="currentColor">
        <path d="M6 1l5 8H1z" />
      </svg>
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}

function StatCard({
  label,
  value,
  sub,
  delta,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  delta?: number;
  accent?: string;
}) {
  return (
    <Card className="glass-hover group overflow-hidden">
      {accent ? <div className={`absolute inset-x-0 top-0 h-1 ${accent} opacity-80 transition-[height,opacity] duration-300 group-hover:h-1.5 group-hover:opacity-100`} /> : null}
      {accent ? <div className={`pointer-events-none absolute -top-10 -right-10 size-28 rounded-full ${accent} opacity-15 blur-2xl transition-opacity duration-500 group-hover:opacity-30`} aria-hidden /> : null}
      <p className="text-[11px] font-bold tracking-widest text-slate-400 uppercase">{label}</p>
      <p className="mt-2 text-2xl font-black tracking-tight text-slate-900">
        <CountUp value={value} />
      </p>
      <div className="mt-1.5 flex items-center gap-2">
        {delta !== undefined ? <Delta value={delta} /> : null}
        {sub ? <span className="text-xs text-slate-500">{sub}</span> : null}
      </div>
    </Card>
  );
}

export default async function DashboardPage() {
  const session = await getPageSession();
  // The platform owner isn't a member of any company: their home is the admin console.
  if (session.org.id <= 0 && session.user.role === "owner") redirect("/dashboard/admin");
  // Hire-only companies and dispatchers start on the bookings board.
  const sells = session.org.products.includes("sales") || session.org.products.includes("shop");
  if (session.org.id > 0 && session.user.role !== "owner" && (!sells || session.org.role === "dispatcher")) redirect("/dashboard/bookings");
  const [data, usage] = await Promise.all([getDashboardData(session!.org.id), getPlanUsage(session!.org.id)]);
  const plan = PLANS[session?.entitlements.plan ?? "free"];
  const currency = session?.org.currency ?? "USD";
  const limits = session?.entitlements.limits;

  const usageRows = limits
    ? [
        { label: "Products", used: usage.products, limit: limits.products },
        { label: "Customers", used: usage.customers, limit: limits.customers },
        { label: "Sales this month", used: usage.salesPerMonth, limit: limits.salesPerMonth },
      ]
    : [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-widest text-indigo-600 uppercase">Overview</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl">
            {session?.org.name ?? "Your workspace"}
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">Here&apos;s how today is shaping up.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/dashboard/sales?new=1" className={btn.accent}>
            <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M10 4v12M4 10h12" strokeLinecap="round" />
            </svg>
            New sale
          </Link>
          <Link href="/dashboard/products" className={btn.outline}>
            Manage products
          </Link>
        </div>
      </header>

      <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Revenue this month"
          value={formatMoney(data.kpis.revenueCents, currency)}
          delta={data.kpis.revenueDelta}
          sub="vs last month"
          accent="bg-gradient-to-r from-indigo-500 to-violet-500"
        />
        <StatCard
          label="Gross profit"
          value={formatMoney(data.kpis.grossProfitCents, currency)}
          sub={`${data.kpis.margin.toFixed(1)}% margin`}
          accent="bg-gradient-to-r from-emerald-400 to-teal-500"
        />
        <StatCard
          label="Orders"
          value={String(data.kpis.orders)}
          delta={data.kpis.orderDelta}
          sub={`${data.kpis.pendingOrders} awaiting payment`}
          accent="bg-gradient-to-r from-sky-400 to-blue-500"
        />
        <StatCard
          label="Stock value (cost)"
          value={formatMoney(data.kpis.stockValueCents, currency)}
          sub={`${data.kpis.skuCount} SKUs · retail ${formatMoney(data.kpis.retailValueCents, currency)}`}
          accent="bg-gradient-to-r from-amber-400 to-orange-500"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <SectionHeader
            title="Monthly sales"
            description="Revenue, cost and profit for the last eight months."
            action={
              <div className="flex items-center gap-3 text-[11px] font-semibold text-slate-500">
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-indigo-500" /> Revenue
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm bg-emerald-500" /> Profit
                </span>
              </div>
            }
          />
          <div className="mt-6">
            <RevenueChart data={data.series} />
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 sm:grid-cols-4">
            {data.series.slice(-4).map((point) => {
              const profit = point.revenueCents - point.costCents;
              return (
                <div key={point.key}>
                  <p className="text-[11px] font-bold tracking-wide text-slate-400 uppercase">
                    {new Date(`${point.key}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short" })}
                  </p>
                  <p className="mt-1 text-sm font-bold text-slate-900">{formatMoney(point.revenueCents, currency)}</p>
                  <p className="text-[11px] font-semibold text-emerald-600">
                    {formatMoney(profit, currency)} profit
                  </p>
                </div>
              );
            })}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <SectionHeader title="Your plan" description={`${plan.name} · ${titleize(session?.entitlements.status ?? "active")}`} />
            <div className="mt-4 space-y-4">
              {usageRows.map((row) => (
                <div key={row.label}>
                  <div className="mb-1.5 flex items-baseline justify-between text-xs">
                    <span className="font-semibold text-slate-700">{row.label}</span>
                    <span className="font-mono text-slate-500">
                      {row.used} / {row.limit >= 100000 ? "∞" : row.limit.toLocaleString("en-US")}
                    </span>
                  </div>
                  <ProgressBar
                    value={row.used}
                    max={Math.min(row.limit, 100000)}
                    tone={row.used / row.limit > 0.85 ? "rose" : "indigo"}
                  />
                </div>
              ))}
            </div>
            {!session?.entitlements.isPaid ? (
              <Link href="/dashboard/subscription" className={`${btn.accent} mt-5 w-full`}>
                Upgrade for full access
              </Link>
            ) : (
              <Link href="/dashboard/subscription" className={`${btn.outline} mt-5 w-full`}>
                Manage subscription
              </Link>
            )}
          </Card>

          <Card>
            <SectionHeader
              title="Low stock alerts"
              description={`${data.lowStock.length} SKUs at or below reorder level`}
            />
            {data.lowStock.length === 0 ? (
              <EmptyState icon="✅" title="Stock levels healthy" description="Nothing has dropped below its reorder point." />
            ) : (
              <ul className="mt-4 space-y-3">
                {data.lowStock.map((item) => (
                  <li key={item.id} className="flex items-center gap-3">
                    <span
                      className={`flex size-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold ${
                        item.stockQty === 0 ? "bg-rose-50 text-rose-600" : "bg-amber-50 text-amber-600"
                      }`}
                    >
                      {item.stockQty}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-800">{item.name}</p>
                      <p className="truncate text-[11px] text-slate-400">
                        {item.sku} · reorder at {item.reorderLevel}
                      </p>
                    </div>
                    <Link href="/dashboard/inventory" className={btn.tiny}>
                      Adjust
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2" padded={false}>
          <div className="flex items-center justify-between px-5 py-4">
            <SectionHeader title="Recent transactions" description="The latest invoices raised in the workspace." />
            <Link href="/dashboard/sales" className={btn.tiny}>
              View all
            </Link>
          </div>
          {data.recentSales.length === 0 ? (
            <EmptyState
              icon="🧾"
              title="No sales yet"
              description="Record your first sale to start seeing analytics here."
              action={
                <Link href="/dashboard/sales?new=1" className={btn.accent}>
                  Create a sale
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {data.recentSales.map((sale) => (
                <div key={sale.id} className="flex items-center gap-3 px-5 py-3.5">
                  <span className="font-mono text-xs font-semibold text-slate-400">{sale.reference}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-slate-800">
                      {sale.customerName ?? "Walk-in customer"}
                    </p>
                    <p className="text-[11px] text-slate-400">{formatDate(sale.soldAt)}</p>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${statusTone(sale.status)}`}
                  >
                    {titleize(sale.status)}
                  </span>
                  <span className="w-24 text-right text-sm font-bold text-slate-900">
                    {formatMoney(sale.totalCents, currency)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="space-y-6">
          <Card>
            <SectionHeader title="Top products" description="By revenue in the last 60 days." />
            {data.topProducts.length === 0 ? (
              <EmptyState icon="📦" title="No product sales yet" />
            ) : (
              <ul className="mt-4 space-y-3.5">
                {data.topProducts.map((product, index) => (
                  <li key={`${product.productId}-${product.name}`}>
                    <div className="mb-1.5 flex items-center gap-2">
                      <span className="flex size-5 items-center justify-center rounded-md bg-slate-100 text-[10px] font-bold text-slate-500">
                        {index + 1}
                      </span>
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-800">{product.name}</p>
                      <span className="text-xs font-bold text-slate-900">{formatMoney(product.revenue, currency)}</span>
                    </div>
                    <ProgressBar value={product.revenue} max={data.topProducts[0].revenue} tone="emerald" />
                    <p className="mt-1 text-[11px] text-slate-400">{product.units} units sold</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <SectionHeader title="Activity" description="What your team has been doing." />
            <ul className="mt-4 space-y-4">
              {data.activity.map((event) => (
                <li key={event.id} className="flex gap-3">
                  <span className="mt-1 size-2 shrink-0 rounded-full bg-indigo-400 ring-4 ring-indigo-100" />
                  <div className="min-w-0">
                    <p className="text-sm leading-snug text-slate-700">
                      <span className="font-semibold text-slate-900">{event.actorName ?? "Someone"}</span>{" "}
                      {event.action} {event.entity}
                    </p>
                    {event.detail ? <p className="mt-0.5 text-xs text-slate-500">{event.detail}</p> : null}
                    <p className="mt-0.5 text-[11px] text-slate-400">{formatDate(event.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>

      {session?.entitlements.modules.purchases || session?.user.role === "owner" ? (
        <Card>
          <SectionHeader
            title="Purchasing snapshot"
            description="Supplier spend over the last 30 days."
            action={
              <Link href="/dashboard/purchases" className={btn.tiny}>
                Open purchases
              </Link>
            }
          />
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Supplier spend</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{formatMoney(data.kpis.purchaseSpendCents, currency)}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Open orders</p>
              <p className="mt-1 text-xl font-bold text-slate-900">{data.kpis.openPurchaseOrders}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">Stock margin</p>
              <p className="mt-1 text-xl font-bold text-slate-900">
                {data.kpis.retailValueCents > 0
                  ? (
                      ((data.kpis.retailValueCents - data.kpis.stockValueCents) / data.kpis.retailValueCents) *
                      100
                    ).toFixed(1)
                  : "0.0"}
                %
              </p>
            </div>
          </div>
        </Card>
      ) : (
        <Card className="border-dashed">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-semibold tracking-tight text-slate-900">Purchases & stock control</h3>
                <Badge tone="amber">Locked</Badge>
              </div>
              <p className="mt-1 max-w-lg text-sm text-slate-500">
                Purchase orders, supplier spend and stock adjustments are part of the Pro and Business plans.
              </p>
            </div>
            <Link href="/dashboard/subscription" className={btn.accent}>
              Unlock with Pro
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}
