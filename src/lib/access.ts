/**
 * Who can do what — shared by API routes (enforcement) and the UI (hiding
 * what you can't use). Pure functions: safe on server and client.
 */

/* ------------------------------------------------------------------ */
/* Products: what a company uses Itekadeck for                         */
/* ------------------------------------------------------------------ */

export const PRODUCTS = {
  sales: {
    name: "Itekadeck Sales",
    short: "Sales",
    icon: "📈",
    tagline: "Invoices, customers, products, purchases and stock.",
    for: "Shops, wholesalers and distributors",
  },
  logistics: {
    name: "Itekadeck Logistics",
    short: "Logistics",
    icon: "🚚",
    tagline: "Fleet, bookings calendar, drivers and a hire website.",
    for: "Car, truck, bus and equipment hire",
  },
  shop: {
    name: "Itekadeck Shop",
    short: "Shop",
    icon: "🛍️",
    tagline: "Your own online store with cart, checkout and customer accounts.",
    for: "Selling products online",
  },
} as const;

export type ProductKey = keyof typeof PRODUCTS;
export const PRODUCT_KEYS = Object.keys(PRODUCTS) as ProductKey[];

export function parseProducts(value: string | null | undefined): ProductKey[] {
  const set = new Set(
    String(value ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter((s): s is ProductKey => (PRODUCT_KEYS as string[]).includes(s)),
  );
  return PRODUCT_KEYS.filter((k) => set.has(k));
}

export function serializeProducts(list: readonly string[]) {
  const products = parseProducts(list.join(","));
  return products.length ? products.join(",") : "sales";
}

/* ------------------------------------------------------------------ */
/* Roles inside a company                                              */
/* ------------------------------------------------------------------ */

export const ROLES = {
  owner: { label: "Owner", description: "Everything, including billing and the team." },
  admin: { label: "Admin", description: "Everything except ownership and billing." },
  staff: { label: "Sales staff", description: "Records sales, customers, products and stock. Can't delete or manage the team." },
  dispatcher: { label: "Dispatcher", description: "Manages bookings, pick-ups and returns, and customers. Sees the fleet." },
  shop_manager: { label: "Shop manager", description: "Runs the online shop: products, photos, prices, discounts and online orders." },
} as const;

export type RoleKey = keyof typeof ROLES;
export const ASSIGNABLE_ROLES = ["admin", "staff", "dispatcher", "shop_manager"] as const;

export type Permission =
  | "sales.write"
  | "customers.write"
  | "products.write"
  | "stock.write"
  | "fleet.write"
  | "bookings.write"
  | "shop.manage"
  | "brand.manage"
  | "team.manage"
  | "expenses.write";

const GRANTS: Record<string, Permission[]> = {
  owner: ["sales.write", "customers.write", "products.write", "stock.write", "fleet.write", "bookings.write", "shop.manage", "brand.manage", "team.manage", "expenses.write"],
  admin: ["sales.write", "customers.write", "products.write", "stock.write", "fleet.write", "bookings.write", "shop.manage", "brand.manage", "team.manage", "expenses.write"],
  // Cashiers and dispatchers pay small costs (transport, fuel) out of the drawer.
  staff: ["sales.write", "customers.write", "products.write", "stock.write", "expenses.write"],
  dispatcher: ["bookings.write", "customers.write", "expenses.write"],
  shop_manager: ["sales.write", "customers.write", "products.write", "shop.manage"],
};

export function roleCan(role: string, permission: Permission) {
  return (GRANTS[role] ?? []).includes(permission);
}

export function roleLabel(role: string) {
  return ROLES[role as RoleKey]?.label ?? role;
}

/** Which product each permission belongs to (any one of them is enough). */
export const PERMISSION_PRODUCTS: Partial<Record<Permission, ProductKey[]>> = {
  "sales.write": ["sales", "shop"],
  "products.write": ["sales", "shop"],
  "stock.write": ["sales", "shop"],
  "fleet.write": ["logistics"],
  "bookings.write": ["logistics"],
  "shop.manage": ["shop", "logistics"],
};

/** Roles that make sense for the products a company runs (admin always does). */
export function roleFitsProducts(role: string, products: readonly string[]) {
  const has = (p: string) => products.includes(p);
  if (role === "dispatcher") return has("logistics");
  if (role === "shop_manager") return has("shop") || has("logistics");
  if (role === "staff") return has("sales") || has("shop");
  return true;
}
