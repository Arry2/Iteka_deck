"use client";

import { createContext, useContext, type ReactNode } from "react";
import { roleCan, type Permission } from "@/lib/access";

export type WorkspaceInfo = {
  /** Display currency of the active organisation (ISO 4217). */
  currency: string;
  /** Owner/admin of the active organisation (or platform owner). */
  canManage: boolean;
  /** The plan includes downloads (Excel, PDF, CSV). */
  canExport: boolean;
  /** Caller's role in the organisation. */
  role?: string;
  /** Itekadeck products the organisation uses. */
  products?: string[];
  /** Platform owner (super admin) — may do everything. */
  isPlatformOwner?: boolean;
  /** Active company's name (printed on offline receipts). */
  orgName?: string;
};

const WorkspaceContext = createContext<WorkspaceInfo>({ currency: "USD", canManage: false, canExport: false });

/** True when the signed-in user's role grants this permission (UI hint; the API enforces it). */
export function useCan(permission: Permission) {
  const w = useContext(WorkspaceContext);
  return Boolean(w.isPlatformOwner || (w.role && roleCan(w.role, permission)));
}

/** Provides the active organisation's context to client components. */
export function WorkspaceProvider({ value, children }: { value: WorkspaceInfo; children: ReactNode }) {
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  return useContext(WorkspaceContext);
}

export function useCurrency() {
  return useContext(WorkspaceContext).currency;
}
