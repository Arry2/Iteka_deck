"use client";

import { useEffect, useRef, useState } from "react";
import { AiText } from "@/components/ai-text";
import { Spinner } from "@/components/ui";

type Turn = { role: "user" | "assistant"; text: string; error?: boolean };

/** The AI chat helper on a company's website: a round button that opens a small chat. */
export function StoreChat({ slug, companyName, sells, hires, hidden }: { slug: string; companyName: string; sells: boolean; hires: boolean; hidden?: boolean }) {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [turns, busy, open]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const suggestions = [
    ...(sells ? ["What do you sell?", "Is it in stock?"] : []),
    ...(hires ? ["Which cars are free this weekend?", "How much is a car with a driver?"] : []),
    "Where is my order?",
  ].slice(0, 4);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    const history = [...turns.filter((t) => !t.error), { role: "user" as const, text }];
    setTurns((all) => [...all, { role: "user", text }]);
    setDraft("");
    setBusy(true);
    try {
      const res = await fetch(`/api/shop/${slug}/assistant`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages: history }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Sorry, something went wrong.");
      setTurns((all) => [...all, { role: "assistant", text: String(data.answer ?? "") }]);
    } catch (e) {
      setTurns((all) => [...all, { role: "assistant", text: e instanceof Error ? e.message : "Sorry, something went wrong.", error: true }]);
    } finally {
      setBusy(false);
    }
  }

  if (hidden) return null;

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="brand-btn fixed right-4 bottom-4 z-40 flex items-center gap-2 rounded-full px-4 py-3 text-sm font-semibold shadow-xl sm:right-6 sm:bottom-6"
        aria-label={`Chat with ${companyName}`}
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M4 5.5h16v10H9l-5 4v-14Z" />
          <path d="M8 10.5h.01M12 10.5h.01M16 10.5h.01" />
        </svg>
        Ask us
      </button>
    );
  }

  return (
    <section
      role="dialog"
      aria-label={`Chat with ${companyName}`}
      className="glass glass-strong fixed inset-x-2 bottom-2 z-40 flex h-[min(560px,85vh)] flex-col overflow-hidden rounded-3xl shadow-2xl sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[380px]"
    >
      <header className="flex items-center justify-between gap-2 border-b border-white/60 px-4 py-3" style={{ background: "color-mix(in oklab, var(--brand) 10%, transparent)" }}>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold text-slate-900">{companyName}</p>
          <p className="text-[11px] text-slate-500">AI helper · answers from this website</p>
        </div>
        <button type="button" onClick={() => setOpen(false)} className="grid size-9 place-items-center rounded-full text-slate-500 hover:bg-white/70 hover:text-slate-900" aria-label="Close chat">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
        {turns.length === 0 ? (
          <div>
            <div className="rounded-2xl rounded-tl-md bg-white/80 px-3.5 py-2.5 text-sm text-slate-800 ring-1 ring-slate-200">
              Hello! Ask me about {[sells ? "products and prices" : "", hires ? "vehicles and dates" : ""].filter(Boolean).join(" or ")}, or about your order.
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => ask(s)} className="rounded-full bg-white/70 px-3 py-1.5 text-xs text-slate-700 ring-1 ring-slate-200 hover:bg-white">
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((t, i) =>
            t.role === "user" ? (
              <div key={i} className="flex justify-end">
                <p className="brand-btn max-w-[85%] rounded-2xl rounded-br-md px-3.5 py-2 text-sm whitespace-pre-wrap">{t.text}</p>
              </div>
            ) : (
              <div key={i} className={`max-w-[90%] rounded-2xl rounded-tl-md px-3.5 py-2 ring-1 ${t.error ? "bg-rose-50 text-rose-700 ring-rose-200" : "bg-white/85 text-slate-800 ring-slate-200"}`}>
                <AiText text={t.text} />
              </div>
            ),
          )
        )}
        {busy ? (
          <p className="flex items-center gap-2 text-xs text-slate-500">
            <Spinner className="size-3.5" /> Typing…
          </p>
        ) : null}
        <div ref={endRef} />
      </div>
      <form
        className="border-t border-white/60 p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(draft);
        }}
      >
        <div className="flex gap-2">
          <label htmlFor="store-chat-input" className="sr-only">
            Your message
          </label>
          <input
            id="store-chat-input"
            ref={inputRef}
            value={draft}
            maxLength={1000}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Type your question…"
            autoComplete="off"
            className="min-h-11 w-full rounded-xl border border-slate-200/80 bg-white/85 px-3.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-slate-400"
          />
          <button type="submit" className="brand-btn shrink-0 px-4" disabled={busy || !draft.trim()}>
            Send
          </button>
        </div>
        <p className="mt-1.5 text-[10px] text-slate-500">AI can make mistakes. Prices and stock are confirmed when you order.</p>
      </form>
    </section>
  );
}
