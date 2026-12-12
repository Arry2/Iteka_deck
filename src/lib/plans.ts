export type PlanId = "free" | "pro" | "business";

export type PlanFeature = { label: string; included: boolean };

export type Plan = {
  id: PlanId;
  name: string;
  tagline: string;
  monthlyCents: number;
  yearlyCents: number;
  /** Price before this company's discount, when it has one. */
  listMonthlyCents?: number;
  listYearlyCents?: number;
  highlight?: boolean;
  badge?: string;
  limits: {
    products: number;
    customers: number;
    salesPerMonth: number;
    users: number;
    vehicles: number;
    /** AI answers per month (assistant, receipt checks, writing, website chat). */
    aiPerMonth: number;
  };
  features: PlanFeature[];
  /** Modules gated behind the plan. */
  modules: {
    purchases: boolean;
    stockAdjustments: boolean;
    reports: boolean;
    teamManagement: boolean;
    dataExport: boolean;
    /** Public storefront (equipment shop + vehicle hire requests). */
    onlineShop: boolean;
    /** AI assistant, receipt reader, product writer and website chat. */
    ai: boolean;
  };
};

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: "free",
    name: "Starter",
    tagline: "For solo sellers testing the waters.",
    monthlyCents: 0,
    yearlyCents: 0,
    limits: {
      products: 15,
      customers: 10,
      salesPerMonth: 20,
      users: 1,
      vehicles: 3,
      aiPerMonth: 0,
    },
    features: [
      { label: "15 products", included: true },
      { label: "10 customers", included: true },
      { label: "20 sales / month", included: true },
      { label: "Basic dashboard", included: true },
      { label: "Purchase orders", included: false },
      { label: "Stock adjustments", included: false },
      { label: "Team seats", included: false },
      { label: "Download to Excel, PDF or CSV", included: false },
      { label: "3 vehicles for hire", included: true },
      { label: "Online shop", included: false },
      { label: "AI assistant & helpers", included: false },
    ],
    modules: {
      purchases: false,
      stockAdjustments: false,
      reports: false,
      teamManagement: false,
      dataExport: false,
      onlineShop: false,
      ai: false,
    },
  },
  pro: {
    id: "pro",
    name: "Pro",
    tagline: "Everything a growing sales team needs.",
    monthlyCents: 2900,
    yearlyCents: 27900,
    highlight: true,
    badge: "Most popular",
    limits: {
      products: 500,
      customers: 1000,
      salesPerMonth: 2000,
      users: 5,
      vehicles: 40,
      aiPerMonth: 500,
    },
    features: [
      { label: "500 products", included: true },
      { label: "1,000 customers", included: true },
      { label: "2,000 sales / month", included: true },
      { label: "Purchase orders & suppliers", included: true },
      { label: "Stock adjustments", included: true },
      { label: "5 team seats", included: true },
      { label: "Download to Excel, PDF or CSV", included: true },
      { label: "40 vehicles for hire", included: true },
      { label: "Online shop & vehicle hire page", included: true },
      { label: "AI assistant & helpers (500 / month)", included: true },
    ],
    modules: {
      purchases: true,
      stockAdjustments: true,
      reports: true,
      teamManagement: true,
      dataExport: true,
      onlineShop: true,
      ai: true,
    },
  },
  business: {
    id: "business",
    name: "Business",
    tagline: "Multi-location inventory and reporting.",
    monthlyCents: 8900,
    yearlyCents: 85900,
    badge: "Best value",
    limits: {
      products: 100000,
      customers: 100000,
      salesPerMonth: 100000,
      users: 25,
      vehicles: 100000,
      aiPerMonth: 3000,
    },
    features: [
      { label: "Unlimited products", included: true },
      { label: "Unlimited customers", included: true },
      { label: "Unlimited monthly sales", included: true },
      { label: "Everything in Pro", included: true },
      { label: "25 team seats", included: true },
      { label: "Full data export", included: true },
      { label: "Unlimited fleet & bookings", included: true },
      { label: "Online shop & vehicle hire page", included: true },
      { label: "AI assistant & helpers (3,000 / month)", included: true },
      { label: "Priority support", included: true },
    ],
    modules: {
      purchases: true,
      stockAdjustments: true,
      reports: true,
      teamManagement: true,
      dataExport: true,
      onlineShop: true,
      ai: true,
    },
  },
};

export const PLAN_LIST: Plan[] = [PLANS.free, PLANS.pro, PLANS.business];

export function isPlanId(value: string): value is PlanId {
  return value === "free" || value === "pro" || value === "business";
}

export function asPlanId(value: string | null | undefined): PlanId {
  return value && isPlanId(value) ? value : "free";
}

// Prices the platform owner can change live in src/lib/platform.ts (getPlatform / quotePlan).

/* ------------------------------------------------------------------ */
/* Entitlement helpers                                                 */
/* ------------------------------------------------------------------ */

export type Entitlements = {
  plan: PlanId;
  planName: string;
  status: string;
  grantedByOwner: boolean;
  limits: Plan["limits"];
  modules: Plan["modules"];
  currentPeriodEnd: Date | null;
  isPaid: boolean;
  isOwner: boolean;
};

export function entitlementsFor(
  plan: PlanId,
  status: string,
  grantedByOwner: boolean,
  currentPeriodEnd: Date | null,
  isOwner: boolean,
): Entitlements {
  const active = isOwner || (status === "active" && plan !== "free");
  return {
    plan,
    planName: PLANS[plan].name,
    status,
    grantedByOwner,
    limits: PLANS[plan].limits,
    modules: PLANS[plan].modules,
    currentPeriodEnd,
    isPaid: active,
    isOwner,
  };
}

