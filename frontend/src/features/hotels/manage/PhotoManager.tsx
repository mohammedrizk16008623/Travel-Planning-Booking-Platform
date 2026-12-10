"use client";

import { useRef, useState } from "react";

import { ConfirmDialog } from "@/features/blog/components/ConfirmDialog";
import { api } from "@/features/platform/client";
import { ui } from "@/features/platform/ui";

import { MAX_PHOTOS, photoFileName, photoProblem, uploadHotelPhoto } from "../client";
import { Status } from "./Status";
import { useAction } from "./useAction";

/** HTL-01 + GEN-08: up to 5 JPG/PNG photos of at most 5 MB each. */
export function PhotoManager({ hotelId, photos }: { hotelId: string; photos: string[] }) {
  const { busy, error, success, run, setError } = useAction();
  const [removing, setRemoving] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const full = photos.length >= MAX_PHOTOS;

  async function upload(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const problem = photoProblem(file);
    if (problem) return setError(problem);
    await run(() => uploadHotelPhoto(hotelId, file), "Photo added.");
  }

  async function remove() {
    if (!removing) return;
    const ok = await run(
      () => api(`/hotels/${hotelId}/photos/${encodeURIComponent(photoFileName(removing))}`, { method: "DELETE" }),
      "Photo removed.",
    );
    if (ok) setRemoving(null);
  }

  return (
    <section className={`${ui.card} flex flex-col gap-4`} aria-labelledby="photos-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="photos-title" className={ui.subtitle}>Photos</h2>
          <p className={ui.muted}>{photos.length} of {MAX_PHOTOS} · JPG or PNG, up to 5 MB each.</p>
        </div>
        <label className={`${ui.button} cursor-pointer ${full || busy ? "pointer-events-none opacity-60" : ""}`}>
          {busy ? "Working…" : "Add photo"}
          <input ref={input} type="file" accept="image/jpeg,image/png" className="sr-only" disabled={full || busy} onChange={upload} />
        </label>
      </div>
      {full && <p className={ui.muted}>Remove a photo to add another one.</p>}
      {photos.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-slate-500">No photos yet. Guests see the first photo in search results.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((url, index) => (
            <li key={url} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt={`Hotel photo ${index + 1}`} className="h-32 w-full rounded-xl object-cover" />
              {index === 0 && <span className="absolute left-2 top-2 rounded bg-white/90 px-2 py-0.5 text-xs font-semibold">Cover</span>}
              <button type="button" onClick={() => setRemoving(url)} className="absolute right-2 top-2 rounded bg-white/95 px-2 py-1 text-xs font-semibold text-red-700 hover:bg-white">
                Remove<span className="sr-only"> photo {index + 1}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Status error={removing ? null : error} success={success} />
      {removing && <ConfirmDialog
        open={removing !== null}
        title="Remove this photo?"
        message="The photo is deleted from the server and can't be restored."
        confirmLabel="Remove photo"
        busy={busy}
        error={removing ? error : null}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />}
    </section>
  );
}
