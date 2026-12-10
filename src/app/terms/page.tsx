import type { Metadata } from "next";
import Link from "next/link";
import { LegalShell, Section } from "@/components/legal-shell";
import { LEGAL } from "@/lib/legal";
import { getPlatform } from "@/lib/platform";

export const metadata: Metadata = { title: "Terms of Service — Itekadeck" };
export const dynamic = "force-dynamic";

export default async function TermsPage() {
  const { support } = await getPlatform();
  return (
    <LegalShell
      kicker="Legal"
      title="Terms of Service"
      updated={LEGAL.lastUpdated}
      support={support}
      intro={
        <>
          These terms are the agreement between {LEGAL.operatorName} and every business that uses Itekadeck. By creating an account you accept them. The{" "}
          <Link href="/privacy" className="font-semibold text-indigo-600 underline">Privacy Policy</Link> explains how personal data is handled.
        </>
      }
    >
      <Section id="who" title="1. Who we are">
        <p>
          Itekadeck is operated by <strong>{LEGAL.operatorName}</strong>, {LEGAL.operatorAddress}
          {LEGAL.registrationNumber ? ` (registration ${LEGAL.registrationNumber})` : ""}. Support: {support.phone}, {support.email}.
        </p>
      </Section>
      <Section id="accounts" title="2. Your account">
        <ul className="list-disc space-y-1 pl-5">
          <li>Give true details when you sign up and keep them up to date.</li>
          <li>Keep your password private and turn on two-factor sign-in for owner accounts. You are responsible for what is done with your account and by the team members you invite.</li>
          <li>You must be at least 18, or have the authority to act for the business you register.</li>
        </ul>
      </Section>
      <Section id="plans" title="3. Plans and payments">
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Starter</strong> is free with the limits shown on the pricing page. <strong>Pro</strong> and <strong>Business</strong> are paid monthly or yearly at the prices shown when you pay.</li>
          <li>A paid period is not refunded if you stop early, unless the law requires it. Prices can change; a change applies from your next payment, never to a period already paid.</li>
          <li>Discounts and gifted plans are given at our discretion and end on the date shown.</li>
          <li>If a paid period ends without renewal, the company returns to Starter. Nothing is deleted, but features beyond Starter stop until you renew.</li>
        </ul>
      </Section>
      <Section id="data" title="4. Your data">
        <p>
          The records you put in Itekadeck (products, sales, customers, vehicles, bookings, photos) belong to your business. You allow us to store, copy and display them only to run the service for you. You can export them at any time from the dashboard (Excel, PDF or CSV on paid plans), or ask support for a copy.
        </p>
      </Section>
      <Section id="websites" title="5. Company websites and your customers">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            Your company website (/shop/your-name) sells your products and vehicles, not ours. You set the prices, confirm each order and hire, deliver, and handle taxes, returns and refunds under the laws that apply to you.
          </li>
          <li>
            Payments from your customers go to you directly (MoMo, bank, cash). Itekadeck does not hold or move that money. A proof of payment counts only when someone in your team approves it, so check it against your own account first.
          </li>
          <li>You are the controller of your customers&apos; personal data; we process it for you as described in the Privacy Policy.</li>
        </ul>
      </Section>
      <Section id="use" title="6. Acceptable use">
        <p>Do not use Itekadeck to:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>sell anything illegal, or deceive customers about prices, stock or vehicles;</li>
          <li>send spam, upload harmful files, or try to reach another company&apos;s data;</li>
          <li>test, overload or attack the service, or copy it to build a competing one.</li>
        </ul>
        <p>We may suspend or ban an account that breaks these rules, and will tell you why unless the law prevents it.</p>
      </Section>
      <Section id="offline" title="7. Using the app offline">
        <p>
          The installed app keeps copies of the pages you open, and sales or product changes made without internet, on your device until they sync. Protect the device with a lock screen, sign out on shared devices, and reconnect regularly: work that never syncs is not on our servers. A sale made offline is checked again by the server when it syncs and can be refused, for example when stock has run out.
        </p>
      </Section>
      <Section id="service" title="8. Availability and changes">
        <p>
          We work to keep Itekadeck available and safe, with daily backups by our hosting providers, but we cannot promise it will never be interrupted. We may improve or change features; when a change takes away something you pay for, we will tell you ahead of time.
        </p>
      </Section>
      <Section id="closing" title="9. Closing an account">
        <p>
          You can stop at any time. When a company or account is deleted, its data is removed from the live system straight away; backup copies expire on our providers&apos; backup schedule. Export what you need first.
        </p>
      </Section>
      <Section id="liability" title="10. Responsibility">
        <p>
          Itekadeck is a tool: decisions about your stock, prices, hires and money are yours. As far as the law allows, we are not responsible for indirect losses such as lost profit, and our total responsibility is limited to what you paid us in the 12 months before the problem. Nothing here limits rights you have under consumer law.
        </p>
      </Section>
      <Section id="law" title="11. Law and disputes">
        <p>These terms are governed by the laws of {LEGAL.governingLaw}. We will first try to settle any disagreement by talking with you; if that fails, the competent courts of {LEGAL.governingLaw} decide.</p>
      </Section>
      <Section id="changes" title="12. Changes to these terms">
        <p>We may update these terms. Important changes are announced in the dashboard or by email at least 14 days before they apply. The date at the top shows the latest version.</p>
      </Section>
    </LegalShell>
  );
}
