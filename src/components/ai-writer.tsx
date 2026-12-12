"use client";

import { UiIcon } from "@/components/icons";
import { useEffect, useState } from "react";
import { btn, Spinner } from "@/components/ui";

type Status = { enabled: boolean; included: boolean };
let statusOnce: Promise<Status | null> | null = null;
/** Asked once per page load: is AI available to this company? */
function aiStatus() {
  statusOnce ??= fetch("/api/ai/status", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<Status>) : null))
    .catch(() => null);
  return statusOnce;
}

const LANGUAGES = [
  ["en", "English"],
  ["rw", "Kinyarwanda"],
  ["fr", "Français"],
  ["sw", "Kiswahili"],
] as const;

/**
 * "Write with AI" under a description box. Uses the item's name and
 * details (and its first photo, once saved) to write a short description
 * for customers. Hidden when the company's plan has no AI.
 */
export function AiWriteButton({
  kind,
  id,
  context,
  onText,
}: {
  kind: "product" | "vehicle";
  id?: number;
  context: () => { name: string; details: string };
  onText: (text: string) => void;
}) {
  const [available, setAvailable] = useState(false);
  const [language, setLanguage] = useState<string>("en");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    void aiStatus().then((s) => live && setAvailable(Boolean(s?.enabled && s.included)));
    return () => {
      live = false;
    };
  }, []);

  if (!available) return null;

  async function write() {
    const { name, details } = context();
    if (!name.trim()) {
      setError("Type the name first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/ai/write", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kind, id, name, details, language }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Couldn't write a description.");
      onText(String(data.text ?? ""));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't write a description.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={`${btn.outline} !px-2.5 !py-1.5 text-xs`} onClick={write} disabled={busy}>
          {busy ? <Spinner className="size-3.5" /> : <UiIcon name="spark" className="mr-1 inline size-4 align-[-3px]" />}
          {busy ? "Writing…" : "Write with AI"}
        </button>
        <label className="sr-only" htmlFor={`ai-lang-${kind}`}>
          Language
        </label>
        <select id={`ai-lang-${kind}`} value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded-lg border border-slate-200/80 bg-white/75 px-2 py-1.5 text-xs text-slate-700">
          {LANGUAGES.map(([code, label]) => (
            <option key={code} value={code}>
              {label}
            </option>
          ))}
        </select>
        <span className="text-[11px] text-slate-500">{id ? "Uses the name, details and first photo." : "Uses the name and details."} Read it before saving.</span>
      </div>
      {error ? <p className="mt-1 text-xs font-medium text-rose-600">{error}</p> : null}
    </div>
  );
}
