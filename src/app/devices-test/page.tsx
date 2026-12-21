import type { Metadata } from "next";
import { ThermalPageSize } from "@/components/thermal-page-size";
import { PrintButton } from "@/app/shop/[slug]/account/invoice/[id]/print-button";

export const metadata: Metadata = { title: "Test receipt", robots: { index: false } };

/** A test strip for printers set up through the normal print dialog. */
export default async function DeviceTestPage({ searchParams }: { searchParams: Promise<{ w?: string }> }) {
  const narrow = (await searchParams).w === "58";
  return (
    <main className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{`@page { size: ${narrow ? 58 : 80}mm 120mm; margin: ${narrow ? 2 : 3}mm; }`}</style>
      <ThermalPageSize selector="#test-strip" widthMm={narrow ? 58 : 80} marginMm={narrow ? 2 : 3} />
      <nav className="mx-auto mb-4 flex max-w-sm justify-end px-4 print:hidden" style={{ ["--brand" as string]: "#1d4d3a" }}>
        <PrintButton />
      </nav>
      <article id="test-strip" className={`mx-auto bg-white p-3 font-mono text-[11px] text-black shadow print:p-0 print:shadow-none ${narrow ? "w-[58mm] print:w-[54mm]" : "w-[80mm] print:w-[74mm]"}`}>
        <p className="text-center text-base font-bold">TEST RECEIPT</p>
        <p className="text-center">{narrow ? "58 mm paper" : "80 mm paper"}</p>
        <div className="my-2 border-t border-dashed border-black" />
        <p>1234567890123456789012345678901234567890123456</p>
        <p className="flex justify-between">
          <span>Left</span>
          <span>Right</span>
        </p>
        <div className="my-2 border-t border-dashed border-black" />
        <p className="text-center">If the line of numbers fits and nothing is cut off, the printer is set up right.</p>
      </article>
    </main>
  );
}
