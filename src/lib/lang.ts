/** Interface language. English is written in the code; Kinyarwanda is applied
 *  on the page by <Translator/> using the dictionary in src/lib/i18n/rw.ts. */
export type Lang = "en" | "rw";
export const LANG_COOKIE = "itk-lang";
export const LANGS: { value: Lang; label: string; short: string }[] = [
  { value: "en", label: "English", short: "EN" },
  { value: "rw", label: "Kinyarwanda", short: "RW" },
];

export function parseLang(v: string | undefined | null): Lang {
  return v === "rw" ? "rw" : "en";
}

export function currentLang(): Lang {
  if (typeof document === "undefined") return "en";
  return parseLang(document.documentElement.lang);
}

/** Saves the choice for a year on this device and reloads the page in it. */
export function setLang(lang: Lang) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LANG_COOKIE}=${lang}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  location.reload();
}
