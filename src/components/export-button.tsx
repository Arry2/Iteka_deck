"use client";

import Link from "next/link";
import { btn } from "@/components/ui";
import { useWorkspace } from "@/components/currency";

/** CSV download (when the plan includes export) or an upgrade nudge. */
export function ExportButton({ type }: { type: "sales" | "products" | "customers" | "purchases" }) {
  const { canExport } = useWorkspace();
  if (!canExport) {
    return (
      <Link href="/dashboard/subscription" className={btn.outline} title="CSV export is included in Pro and Business">
        Export CSV 🔒
      </Link>
    );
  }
  return (
    <a href={`/api/export?type=${type}`} className={btn.outline} download>
      Export CSV
    </a>
  );
}
