/**
 * How well the company knows who sent a website order or hire request:
 * a website account (with a confirmed email) or a guest, and how many
 * earlier orders/hires the same customer has. A hint for the confirmation
 * call, not proof of identity.
 */
export function CustomerTrust({ account, verified, earlier, noun }: { account: boolean; verified: boolean; earlier: number; noun: "order" | "hire" }) {
  const known = verified || earlier > 0;
  const tone = known ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : account ? "bg-slate-100 text-slate-600 ring-slate-200" : "bg-amber-50 text-amber-700 ring-amber-200";
  const who = account ? (verified ? "✓ Account, email confirmed" : "Account") : "Guest";
  const history = earlier > 0 ? ` · ${earlier} earlier ${noun}${earlier === 1 ? "" : "s"}` : account ? "" : " · new";
  const title = account
    ? `Placed from a website account${verified ? " whose email address is confirmed" : ""}.`
    : "Placed without an account. Call the number given to confirm.";
  return (
    <span title={title} className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ring-1 ring-inset ${tone}`}>
      {who}
      {history}
    </span>
  );
}
