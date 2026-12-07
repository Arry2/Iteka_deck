/** Itekadeck support contact and the fixed "Powered by Itekadeck 2026" line. No hooks: works on server and client. */
import Link from "next/link";

/** "0785193454" → "tel:+250785193454" (Rwandan local numbers); other numbers keep their own country code. */
export function telHref(phone: string) {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return `tel:${digits}`;
  if (/^0\d{9}$/.test(digits)) return `tel:+250${digits.slice(1)}`;
  return `tel:${digits}`;
}

export type Support = { phone: string; email: string };

export function SupportLinks({ support, className = "", label = "Itekadeck support" }: { support: Support; className?: string; label?: string | null }) {
  return (
    <span className={className}>
      {label ? <span className="font-semibold">{label}: </span> : null}
      <a href={telHref(support.phone)} className="underline-offset-2 hover:underline">
        {support.phone}
      </a>
      {" · "}
      <a href={`mailto:${support.email}`} className="underline-offset-2 hover:underline">
        {support.email}
      </a>
    </span>
  );
}

/** Shown on every company website and invoice. Companies can't change or hide it. */
export function PoweredBy({ className = "" }: { className?: string }) {
  return (
    <Link href="/" className={`font-semibold ${className}`} data-powered-by="">
      Powered by Itekadeck 2026
    </Link>
  );
}
