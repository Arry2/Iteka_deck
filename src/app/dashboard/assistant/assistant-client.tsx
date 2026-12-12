"use client";

import { UiIcon } from "@/components/icons";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, ApiClientError } from "@/lib/client";
import { AiText } from "@/components/ai-text";
import { btn, Card, inputClass, Spinner } from "@/components/ui";

type Turn = { role: "user" | "assistant"; text: string; error?: boolean };
type Allowance = { used: number; limit: number; left: number } | null;

const STORE_KEY = "itk-assistant-chat";

export function AssistantClient({
  enabled,
  included,
  isPlatformOwner,
  planName,
  canUpgrade,
  firstName,
  sides,
  allowance: initialAllowance,
}: {
  enabled: boolean;
  included: boolean;
  isPlatformOwner: boolean;
  planName: string;
  canUpgrade: boolean;
  firstName: string;
  sides: { sales: boolean; hire: boolean };
  allowance: Allowance;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowance, setAllowance] = useState<Allowance>(initialAllowance);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // Keep the chat while moving between pages (this tab only; cleared on sign-out).
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? "[]") as Turn[];
      // Restored after hydration on purpose: the server can't see this tab's storage.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (Array.isArray(saved) && saved.length) setTurns(saved.slice(-30));
    } catch {
      /* private mode */
    }
  }, []);
  useEffect(() => {
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify(turns.slice(-30)));
    } catch {
      /* private mode */
    }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  const suggestions = [
    ...(sides.sales ? ["How much did we sell today?", "What are my best-selling products this month?", "Which products are running low?", "Who still owes us money?"] : []),
    ...(sides.hire ? ["Which vehicles are free right now?", "What pick-ups and returns do we have this week?", "Are any hires overdue?"] : []),
  ].slice(0, 6);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    const history = [...turns.filter((t) => !t.error), { role: "user" as const, text }];
    setTurns((all) => [...all, { role: "user", text }]);
    setDraft("");
    setBusy(true);
    try {
      const res = await api<{ answer: string; allowance: Allowance }>("/api/ai/assistant", { method: "POST", body: { messages: history } });
      setTurns((all) => [...all, { role: "assistant", text: res.answer }]);
      if (res.allowance) setAllowance(res.allowance);
    } catch (error) {
      const message = error instanceof ApiClientError ? error.message : "Something went wrong. Try again.";
      setTurns((all) => [...all, { role: "assistant", text: message, error: true }]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  const header = (
    <header data-reveal className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 sm:text-[1.75rem]">AI assistant</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-slate-500">
          Ask about your business in your own words, in English, Kinyarwanda or French. Answers come from your company&apos;s own records.
        </p>
      </div>
      {turns.length ? (
        <button type="button" className={btn.outline} onClick={() => setTurns([])} disabled={busy}>
          New chat
        </button>
      ) : null}
    </header>
  );

  if (!included) {
    return (
      <div className="space-y-6">
        {header}
        <Card className="max-w-2xl">
<span className="grid size-10 place-items-center rounded-full bg-indigo-50 text-indigo-700" aria-hidden>
            <UiIcon name="spark" className="size-5" />
          </span>
          <h2 className="mt-3 text-lg font-semibold text-slate-900">AI comes with Pro and Business</h2>
          <p className="mt-1 text-sm text-slate-600">
            You&apos;re on {planName}. Upgrade to ask questions about your sales, stock and hires, have receipts checked for you, get product descriptions written, and add a chat helper to your website.
          </p>
          {canUpgrade ? (
            <Link href="/dashboard/subscription" className={`${btn.primary} mt-4`}>
              See plans
            </Link>
          ) : (
            <p className="mt-3 text-sm text-slate-500">Ask your company&apos;s owner or admin to upgrade.</p>
          )}
        </Card>
      </div>
    );
  }

  if (!enabled) {
    return (
      <div className="space-y-6">
        {header}
        <Card className="max-w-2xl">
          <h2 className="text-lg font-semibold text-slate-900">AI isn&apos;t switched on yet</h2>
          <p className="mt-1 text-sm text-slate-600">
            {isPlatformOwner
              ? "Add GROQ_API_KEY (free plan) or ANTHROPIC_API_KEY in Vercel → Settings → Environment Variables and redeploy. See DEPLOY-VERCEL.md, section “AI features”."
              : "Itekadeck's AI features are being set up. They'll appear here as soon as they're ready."}
          </p>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {header}
      <Card padded={false} className="flex min-h-[60vh] flex-col overflow-hidden">
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6" aria-live="polite">
          {turns.length === 0 ? (
            <div className="mx-auto max-w-2xl py-8 text-center">
              <span className="mx-auto grid size-10 place-items-center rounded-full bg-indigo-50 text-indigo-700" aria-hidden>
                <UiIcon name="spark" className="size-5" />
              </span>
              <p className="mt-3 text-base font-semibold text-slate-900">{firstName ? `Hi ${firstName}, what would you like to know?` : "What would you like to know?"}</p>
              <p className="mt-1 text-sm text-slate-500">Try one of these, or type your own question.</p>
              <div className="mx-auto mt-5 flex max-w-2xl flex-wrap justify-center gap-2">
                {suggestions.map((s) => (
                  <button key={s} type="button" onClick={() => ask(s)} className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-left text-sm text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900">
                    {s}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            turns.map((t, i) =>
              t.role === "user" ? (
                <div key={i} className="flex justify-end">
                  <p className="max-w-[80%] rounded-2xl rounded-br-md bg-slate-100 px-4 py-2.5 text-sm whitespace-pre-wrap text-slate-900">{t.text}</p>
                </div>
              ) : (
                <div key={i} className="flex gap-3">
                  <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-indigo-50 text-indigo-700" aria-hidden>
                    <UiIcon name="spark" className="size-4" />
                  </span>
                  <div className={`max-w-[85%] min-w-0 pt-0.5 ${t.error ? "rounded-lg bg-rose-50 px-3 py-2 text-rose-700" : "text-slate-800"}`}>
                    <AiText text={t.text} />
                  </div>
                </div>
              ),
            )
          )}
          {busy ? (
            <div className="flex items-center gap-2.5 text-sm text-slate-500">
              <span className="grid size-7 place-items-center rounded-full bg-indigo-50 text-indigo-700" aria-hidden>
                <UiIcon name="spark" className="size-4" />
              </span>
              <Spinner /> Looking at your records…
            </div>
          ) : null}
          <div ref={endRef} />
        </div>
        <form
          className="border-t border-slate-200/70 p-3 sm:p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void ask(draft);
          }}
        >
          <div className="flex items-end gap-2">
            <label htmlFor="ai-question" className="sr-only">
              Your question
            </label>
            <textarea
              id="ai-question"
              ref={inputRef}
              rows={1}
              value={draft}
              maxLength={2000}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void ask(draft);
                }
              }}
              placeholder="Ask about sales, stock, customers or hires…"
              className={`${inputClass} max-h-40 min-h-11 resize-none py-2.5`}
            />
            <button type="submit" className={`${btn.primary} min-h-11 shrink-0 px-4`} disabled={busy || !draft.trim()}>
              {busy ? <Spinner /> : "Ask"}
            </button>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            AI can make mistakes. Check important figures in the reports.
            {allowance ? ` ${allowance.left.toLocaleString("en-US")} of ${allowance.limit.toLocaleString("en-US")} AI answers left this month.` : ""}
          </p>
        </form>
      </Card>
    </div>
  );
}
