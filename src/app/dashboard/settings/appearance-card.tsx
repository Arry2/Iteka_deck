import { Card } from "@/components/ui";
import { ThemeSwitch } from "@/components/theme-switch";
import { LanguageSwitch } from "@/components/language-switch";

/** Settings → Appearance: light or dark mode, and the language, saved on this device. */
export function AppearanceCard() {
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            Appearance
          </h2>
          <p className="mt-1 text-sm text-slate-500">
            Light, dark, or follow your phone or computer. Saved on this device.
            Printed invoices and PDFs stay light.
          </p>
        </div>
        <div className="w-full sm:w-auto sm:min-w-[22rem]">
          <ThemeSwitch />
        </div>
      </div>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-5">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-slate-900">Language</h2>
          <p className="mt-1 text-sm text-slate-500">
            The language of the app on this device. Your website visitors choose their own.
          </p>
        </div>
        <div className="w-full sm:w-auto sm:min-w-[22rem]">
          <LanguageSwitch />
        </div>
      </div>
    </Card>
  );
}
