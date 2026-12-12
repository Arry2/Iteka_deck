"use client";

import { useRef, useState } from "react";
import { api } from "@/lib/client";
import { Spinner, useToast } from "@/components/ui";

export type UploadedImage = { id: number; url: string; width?: number | null; height?: number | null };

/** Shrinks a photo in the browser (max 1600px, WebP/JPEG) so uploads are small even on mobile data. */
export async function shrink(file: File, maxSide = 1600): Promise<{ dataUrl: string; width: number; height: number }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Choose a JPEG, PNG or WebP photo.");
  if (file.size > 25_000_000) throw new Error("That photo is too large.");
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  let dataUrl = canvas.toDataURL("image/webp", 0.82);
  if (!dataUrl.startsWith("data:image/webp")) dataUrl = canvas.toDataURL("image/jpeg", 0.85);
  return { dataUrl, width, height };
}

/**
 * Photo gallery editor: upload (several at once), make cover, delete.
 * The first photo is the cover shown in lists and the shop.
 */
export function ImageUploader({
  ownerType,
  ownerId,
  initial,
  max: maxProp,
  onChange,
  compact = false,
}: {
  ownerType: "product" | "vehicle" | "logo";
  ownerId?: number;
  initial: UploadedImage[];
  max?: number;
  onChange?: (images: UploadedImage[]) => void;
  compact?: boolean;
}) {
  const max = maxProp ?? (ownerType === "logo" ? 1 : 6);
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<UploadedImage[]>(initial);
  const [busy, setBusy] = useState<string | null>(null);

  const update = (next: UploadedImage[]) => {
    setImages(next);
    onChange?.(next);
  };

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    const room = ownerType === "logo" ? 1 : max - images.length;
    const list = Array.from(files).slice(0, Math.max(0, room));
    if (!list.length) {
      toast.push({ title: `Up to ${max} photos`, tone: "info" });
      return;
    }
    let next = ownerType === "logo" ? [] : [...images];
    for (const [i, file] of list.entries()) {
      setBusy(`Uploading ${i + 1} of ${list.length}…`);
      try {
        const { dataUrl, width, height } = await shrink(file, ownerType === "logo" ? 600 : 1600);
        const { media } = await api<{ media: UploadedImage }>("/api/media", { method: "POST", body: { ownerType, ownerId, dataUrl, width, height } });
        next = [...next, media];
        update(next);
      } catch (e) {
        toast.push({ title: `Couldn't upload ${file.name}`, description: e instanceof Error ? e.message : undefined, tone: "error" });
      }
    }
    setBusy(null);
    if (input.current) input.current.value = "";
  }

  async function makeCover(img: UploadedImage) {
    setBusy("Saving…");
    try {
      await api(`/api/media/${img.id}`, { method: "PATCH" });
      update([img, ...images.filter((i) => i.id !== img.id)]);
    } catch (e) {
      toast.push({ title: "Couldn't change the cover", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  async function remove(img: UploadedImage) {
    setBusy("Removing…");
    try {
      await api(`/api/media/${img.id}`, { method: "DELETE" });
      update(images.filter((i) => i.id !== img.id));
    } catch (e) {
      toast.push({ title: "Couldn't remove the photo", description: e instanceof Error ? e.message : undefined, tone: "error" });
    } finally {
      setBusy(null);
    }
  }

  const full = ownerType !== "logo" && images.length >= max;
  return (
    <div>
      <div className={`grid gap-2 ${max === 1 ? "grid-cols-1" : compact ? "grid-cols-4" : "grid-cols-3 sm:grid-cols-4"}`}>
        {images.map((img, i) => (
          <div key={img.id} className="group relative aspect-square overflow-hidden rounded-xl bg-slate-100 ring-1 ring-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img.url} alt="" className="size-full object-cover transition-transform duration-500 group-hover:scale-105" />
            {i === 0 && ownerType !== "logo" ? (
              <span className="absolute top-1.5 left-1.5 rounded-md bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">Cover</span>
            ) : null}
            <div className="absolute inset-x-0 bottom-0 flex justify-between gap-1 bg-gradient-to-t from-slate-900/70 to-transparent p-1.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
              {i > 0 && ownerType !== "logo" ? (
                <button type="button" onClick={() => makeCover(img)} className="rounded-md bg-white/90 px-1.5 py-0.5 text-[10px] font-semibold text-slate-800">
                  Make cover
                </button>
              ) : (
                <span />
              )}
              <button type="button" onClick={() => remove(img)} className="rounded-md bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold text-white" aria-label="Remove photo">
                Remove
              </button>
            </div>
          </div>
        ))}
        {!full ? (
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={Boolean(busy) || (!ownerId && ownerType !== "logo")}
            className="press flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/50 text-indigo-600 transition hover:border-indigo-400 hover:bg-indigo-50 disabled:opacity-60"
          >
            {busy ? <Spinner className="size-5" /> : <span className="text-2xl leading-none">＋</span>}
            <span className="px-1 text-center text-[11px] font-semibold">{busy ?? (ownerType === "logo" ? (images.length ? "Replace logo" : "Upload logo") : "Add photos")}</span>
          </button>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple={ownerType !== "logo"}
        className="hidden"
        onChange={(e) => void upload(e.target.files)}
      />
      {ownerType !== "logo" ? (
        <p className="mt-1.5 text-[11px] text-slate-400">
          Up to {max} photos · JPEG, PNG or WebP · resized automatically · first photo is the cover
        </p>
      ) : null}
    </div>
  );
}
