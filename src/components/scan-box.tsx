"use client";

import { useEffect, useRef, useState } from "react";
import { inputClass } from "@/components/styles";

type Detector = { detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>> };
type DetectorCtor = new (o?: { formats?: string[] }) => Detector;

/**
 * Where a barcode goes in. USB and Bluetooth scanners type the code and press Enter,
 * so this is just a box that reacts to Enter. The camera button scans with the phone
 * (Chrome on Android and most computers; not iPhone Safari yet).
 */
export function ScanBox({
  onCode,
  placeholder = "Scan or type a barcode, then Enter",
  autoFocus = false,
  compact = false,
}: {
  onCode: (code: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
}) {
  const [value, setValue] = useState("");
  const [camera, setCamera] = useState(false);
  const cameraSupported = typeof window !== "undefined" && "BarcodeDetector" in window;
  return (
    <div className="flex gap-2">
      <input
        className={`${inputClass} font-mono ${compact ? "py-1.5 text-sm" : ""}`}
        value={value}
        autoFocus={autoFocus}
        inputMode="text"
        autoComplete="off"
        placeholder={placeholder}
        aria-label="Barcode"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const code = value.trim();
            if (code) onCode(code);
            setValue("");
          }
        }}
      />
      {cameraSupported ? (
        <button
          type="button"
          onClick={() => setCamera(true)}
          className="shrink-0 rounded-lg px-3 text-sm font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"
          aria-label="Scan with the camera"
          title="Scan with the camera"
        >
          📷
        </button>
      ) : null}
      {camera ? (
        <CameraScanner
          onClose={() => setCamera(false)}
          onCode={(code) => {
            setCamera(false);
            onCode(code);
          }}
        />
      ) : null}
    </div>
  );
}

function CameraScanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  // Keep the camera running across re-renders: read the latest callback from a ref.
  const callback = useRef(onCode);
  useEffect(() => {
    callback.current = onCode;
  }, [onCode]);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor) return;
    const detector = new Ctor({ formats: ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "qr_code", "itf"] });
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(async (s) => {
        stream = s;
        if (!video.current || stopped) return;
        video.current.srcObject = s;
        await video.current.play().catch(() => undefined);
        const tick = async () => {
          if (stopped || !video.current) return;
          try {
            const found = await detector.detect(video.current);
            if (found[0]?.rawValue) {
              navigator.vibrate?.(60);
              callback.current(found[0].rawValue);
              return;
            }
          } catch {
            /* frame not ready */
          }
          timer = setTimeout(() => void tick(), 180);
        };
        void tick();
      })
      .catch(() => setError("The camera isn't available. Allow camera access for this site, or use a scanner."));
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4" role="dialog" aria-label="Scan a barcode">
      <div className="w-full max-w-md overflow-hidden rounded-2xl bg-black">
        {error ? (
          <p className="p-6 text-center text-sm text-white">{error}</p>
        ) : (
          <div className="relative">
            <video ref={video} className="aspect-[4/3] w-full object-cover" playsInline muted />
            <div className="pointer-events-none absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-emerald-400/90" />
            <p className="absolute inset-x-0 bottom-3 text-center text-xs text-white/80">Hold the barcode inside the box</p>
          </div>
        )}
        <button type="button" onClick={onClose} className="w-full bg-white/10 py-3 text-sm font-semibold text-white hover:bg-white/20">
          Close
        </button>
      </div>
    </div>
  );
}
