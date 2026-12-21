"use client";

import { useParams, usePathname } from "next/navigation";
import { NotFoundCard } from "@/components/not-found-card";

/**
 * Shown for a company website that doesn't exist or isn't switched on, and for
 * an invoice that isn't the signed-in customer's.
 */
export default function ShopNotFound() {
  const pathname = usePathname() ?? "";
  const slug = String(useParams()?.slug ?? "");
  if (/\/account\/invoice\//.test(pathname) && slug) {
    return (
      <NotFoundCard
        title="Invoice not found"
        message="This invoice doesn't exist, or it belongs to a different account. Your own invoices are listed in your account."
        actions={[
          { href: `/shop/${slug}/account?tab=invoices`, label: "My invoices", primary: true },
          { href: `/shop/${slug}`, label: "Back to the website" },
        ]}
      />
    );
  }
  return (
    <NotFoundCard
      title="This website isn't available"
      message="Check the address for typing mistakes. If it's right, the company may not have opened its website yet — contact them for the correct link."
      actions={[{ href: "/", label: "Go to Itekadeck", primary: true }]}
    />
  );
}
