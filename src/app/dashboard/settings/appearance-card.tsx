import { Card } from "@/components/ui";
import { ThemeSwitch } from "@/components/theme-switch";

/** Settings → Appearance: light or dark mode, saved on this device. */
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
    </Card>
  );
}
