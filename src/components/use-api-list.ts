"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { useToast } from "@/components/ui";

type Options<T> = {
  initial: T[];
  endpoint: string;
  /** Key inside the JSON payload that holds the created/updated record. */
  itemKey: string;
  /** Build a temporary optimistic record for a create request. */
  optimisticCreate?: (payload: Record<string, unknown>) => T;
  onError?: (error: ApiClientError) => void;
};

export function useApiList<T extends { id: number }>({
  initial,
  endpoint,
  itemKey,
  optimisticCreate,
  onError,
}: Options<T>) {
  const [items, setItems] = useState<T[]>(initial);
  const [busy, setBusy] = useState(false);
  const [busyIds, setBusyIds] = useState<number[]>([]);
  const initialSignature = useRef(JSON.stringify(initial.map((i) => i.id)));
  const toast = useToast();

  useEffect(() => {
    const signature = JSON.stringify(initial.map((i) => i.id));
    if (signature !== initialSignature.current) {
      initialSignature.current = signature;
      setItems(initial);
    }
  }, [initial]);

  const handleError = useCallback(
    (error: unknown, fallback: string) => {
      const message = error instanceof Error ? error.message : fallback;
      toast.push({ title: "Action failed", description: message, tone: "error" });
      if (error instanceof ApiClientError) onError?.(error);
    },
    [toast, onError],
  );

  const create = useCallback(
    async (payload: Record<string, unknown>): Promise<T | null> => {
      let tempId = 0;
      if (optimisticCreate) {
        tempId = -Date.now();
        const temp = { ...optimisticCreate(payload), id: tempId };
        setItems((prev) => [temp, ...prev]);
      }
      setBusy(true);
      try {
        const result = await api<{ [k: string]: T }>(endpoint, { method: "POST", body: payload });
        const created = result[itemKey] as T;
        setItems((prev) => {
          const withoutTemp = prev.filter((item) => item.id !== tempId);
          return [created, ...withoutTemp];
        });
        toast.push({ title: "Saved", description: "Created successfully.", tone: "success" });
        return created;
      } catch (error) {
        if (tempId) setItems((prev) => prev.filter((item) => item.id !== tempId));
        handleError(error, "Could not create the record.");
        return null;
      } finally {
        setBusy(false);
      }
    },
    [endpoint, itemKey, optimisticCreate, handleError, toast],
  );

  const update = useCallback(
    async (id: number, payload: Record<string, unknown>): Promise<T | null> => {
      const snapshot = items.find((item) => item.id === id);
      setItems((prev) => prev.map((item) => (item.id === id ? ({ ...item, ...payload } as T) : item)));
      setBusyIds((prev) => [...prev, id]);
      try {
        const result = await api<{ [k: string]: T }>(`${endpoint}/${id}`, { method: "PATCH", body: payload });
        const updated = result[itemKey] as T;
        setItems((prev) => prev.map((item) => (item.id === id ? updated : item)));
        toast.push({ title: "Updated", description: "Your changes are live.", tone: "success" });
        return updated;
      } catch (error) {
        if (snapshot) setItems((prev) => prev.map((item) => (item.id === id ? snapshot : item)));
        handleError(error, "Could not save your changes.");
        return null;
      } finally {
        setBusyIds((prev) => prev.filter((x) => x !== id));
      }
    },
    [endpoint, itemKey, items, handleError, toast],
  );

  const remove = useCallback(
    async (id: number): Promise<boolean> => {
      const snapshot = items;
      setItems((prev) => prev.filter((item) => item.id !== id));
      setBusyIds((prev) => [...prev, id]);
      try {
        await api(`${endpoint}/${id}`, { method: "DELETE" });
        toast.push({ title: "Deleted", description: "The record was removed.", tone: "success" });
        return true;
      } catch (error) {
        setItems(snapshot);
        handleError(error, "Could not delete the record.");
        return false;
      } finally {
        setBusyIds((prev) => prev.filter((x) => x !== id));
      }
    },
    [endpoint, items, handleError, toast],
  );

  return {
    items,
    setItems,
    busy,
    busyIds,
    create,
    update,
    remove,
    isBusy: (id: number) => busyIds.includes(id),
  };
}
