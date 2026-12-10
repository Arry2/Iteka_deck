import type { Metadata } from "next";
import { LegalShell, Section } from "@/components/legal-shell";
import { LEGAL } from "@/lib/legal";
import { getPlatform } from "@/lib/platform";

export const metadata: Metadata = { title: "Privacy Policy — Itekadeck" };
export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const { support } = await getPlatform();
  return (
    <LegalShell
      kicker="Legal"
      title="Privacy Policy"
      updated={LEGAL.lastUpdated}
      support={support}
      intro={<>What personal data Itekadeck keeps, why, who sees it, and the rights you have under Rwanda&apos;s Law Nº 058/2021 of 13/10/2021 relating to the protection of personal data and privacy.</>}
    >
      <Section id="who" title="1. Who is responsible">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            For accounts of businesses using Itekadeck, the controller is <strong>{LEGAL.operatorName}</strong>, {LEGAL.operatorAddress}
            {LEGAL.dataProtectionCertificate ? `, data protection certificate ${LEGAL.dataProtectionCertificate}` : ""}. Contact: {support.email}, {support.phone}.
          </li>
          <li>
            For the customers of a business (people who order or hire on a company website), that <strong>business</strong> is the controller and {LEGAL.operatorName} processes the data on its behalf. Questions about an order go to the business first.
          </li>
        </ul>
      </Section>
      <Section id="what" title="2. What we collect">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-xs text-slate-500 uppercase">
              <tr><th className="py-2 pr-4">Whose</th><th className="py-2 pr-4">Data</th><th className="py-2">Why</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 align-top">
              <tr><td className="py-2 pr-4 font-semibold">Business users</td><td className="py-2 pr-4">Name, email, phone, company, password (stored only as a one-way hash), sign-in times, device and IP address of sessions</td><td className="py-2">Run your account, keep it secure, support you, bill paid plans</td></tr>
              <tr><td className="py-2 pr-4 font-semibold">Website customers</td><td className="py-2 pr-4">Name, phone, optional email and delivery address, orders and hires, payment proofs (receipt photo, MoMo message, transaction ID)</td><td className="py-2">Let the business confirm, deliver, track and get paid for the order or hire</td></tr>
              <tr><td className="py-2 pr-4 font-semibold">Business records</td><td className="py-2 pr-4">Customers, sales, stock, vehicles, bookings entered by the business</td><td className="py-2">The service the business signed up for</td></tr>
              <tr><td className="py-2 pr-4 font-semibold">Everyone</td><td className="py-2 pr-4">Request counts per connection</td><td className="py-2">Stop abuse (rate limits); kept for hours, not used for profiling</td></tr>
            </tbody>
          </table>
        </div>
        <p>We do not sell personal data, show advertising, or use tracking or advertising cookies. The only cookies are the ones that keep you signed in.</p>
      </Section>
      <Section id="basis" title="3. Legal grounds">
        <p>We process data to perform the contract with the business, to meet legal duties (accounting, tax, security), with consent where it is asked for, and for our legitimate interest in keeping the service secure. You can withdraw consent at any time without affecting what was done before.</p>
      </Section>
      <Section id="sharing" title="4. Who else handles it">
        <ul className="list-disc space-y-1 pl-5">
          <li><strong>Hosting and database:</strong> {LEGAL.dataLocation}.</li>
          <li><strong>Email:</strong> Brevo sends account and order emails.</li>
          <li><strong>Plan payments:</strong> MTN Mobile Money or a card processor, only when a business pays for a plan.</li>
          <li><strong>Authorities:</strong> only when the law requires it.</li>
        </ul>
        <p>
          Some of these providers store data outside Rwanda. Under article 50 of the law this needs authorisation from the National Cyber Security Authority (NCSA); {LEGAL.dataProtectionCertificate ? "our certificate covers it." : "we are completing this registration."} Each provider is bound to protect the data and use it only for us.
        </p>
      </Section>
      <Section id="keep" title="5. How long we keep it">
        <ul className="list-disc space-y-1 pl-5">
          <li>Account and business records: while the account is open, then removed when it is deleted (backups expire on the providers&apos; schedule).</li>
          <li>Sales, invoices and payments may be kept as long as tax and accounting law requires.</li>
          <li>Sign-in sessions end when you sign out or after inactivity; password-reset and confirmation links expire within hours.</li>
        </ul>
      </Section>
      <Section id="device" title="6. Data on your device (offline app)">
        <p>
          The installed app saves copies of pages you open and your offline changes in your browser, so you can keep working without internet. Signing out removes the saved pages. Changes that have not synced stay until they sync the next time you sign in on that device, so sign out and sync before giving a device to someone else.
        </p>
      </Section>
      <Section id="security" title="7. Security">
        <p>
          Connections are encrypted (HTTPS and encrypted database connections). Passwords are hashed, owners can use two-factor sign-in, every request is checked against the company it belongs to, and links use codes that cannot be guessed. If a breach puts your data at risk, we will tell NCSA within 48 hours of finding out and tell the people affected without undue delay.
        </p>
      </Section>
      <Section id="rights" title="8. Your rights">
        <p>You can ask us, free of charge:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>for a copy of the personal data we hold about you;</li>
          <li>to correct it, or to delete it when there is no reason left to keep it;</li>
          <li>to stop or limit some uses, or to object to them;</li>
          <li>to receive your data in a format you can take elsewhere.</li>
        </ul>
        <p>
          Write to {support.email}. We reply within 30 days. If you are not satisfied, you can complain to the National Cyber Security Authority (Data Protection and Privacy Office).
        </p>
      </Section>
      <Section id="children" title="9. Children">
        <p>Itekadeck is for businesses and is not meant for children under 18.</p>
      </Section>
      <Section id="changes" title="10. Changes">
        <p>We will update this page when our practices change and show the date at the top. Important changes are announced in the dashboard or by email.</p>
      </Section>
    </LegalShell>
  );
}
