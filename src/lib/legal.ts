/**
 * Who runs Itekadeck, as printed on the Terms and Privacy pages.
 * EDIT THESE before relying on the pages: they are placeholders until the
 * owner confirms the registered name, address and certificate numbers.
 * Support phone and email come from Platform admin (Plan prices & support contact).
 */
export const LEGAL = {
  /** Registered name of the business that operates Itekadeck. */
  operatorName: "Itekadeck",
  /** Postal or office address. */
  operatorAddress: "Kigali, Rwanda",
  /** RDB company code or business registration number, once registered. */
  registrationNumber: "",
  /** Data protection and privacy certificate number from NCSA, once issued. */
  dataProtectionCertificate: "",
  /** Where personal data is stored (hosting). */
  dataLocation: "Vercel (application) and Supabase (database, European Union region)",
  /** Date these texts were last changed. */
  lastUpdated: "9 December 2026",
  /** Country whose law governs the Terms and whose courts hear disputes. */
  governingLaw: "the Republic of Rwanda",
} as const;
