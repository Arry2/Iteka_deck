/**
 * Expense categories and helpers. Safe for client and server.
 */
export const EXPENSE_CATEGORIES = [
  { id: "rent", label: "Rent" },
  { id: "salaries", label: "Salaries & wages" },
  { id: "transport", label: "Transport & delivery" },
  { id: "fuel", label: "Fuel" },
  { id: "utilities", label: "Electricity & water" },
  { id: "phone_internet", label: "Phone & internet" },
  { id: "repairs", label: "Repairs & maintenance" },
  { id: "supplies", label: "Office & shop supplies" },
  { id: "marketing", label: "Marketing" },
  { id: "taxes_fees", label: "Taxes, fees & licences" },
  { id: "bank_charges", label: "Bank & MoMo charges" },
  { id: "food", label: "Food & refreshments" },
  { id: "other", label: "Other" },
] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["id"];

export function expenseCategoryLabel(id: string) {
  return EXPENSE_CATEGORIES.find((c) => c.id === id)?.label ?? "Other";
}

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return EXPENSE_CATEGORIES.some((c) => c.id === value);
}
