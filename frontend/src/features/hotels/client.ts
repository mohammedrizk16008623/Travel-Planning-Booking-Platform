"use client";

import { refreshSession } from "@/features/platform/client";
import { responseError } from "@/features/platform/errors";
import { loginUrl } from "@/features/platform/navigation";

/** GEN-08: send one JPG or PNG to POST /api/hotels/:id/photos as multipart. */
export async function uploadHotelPhoto(hotelId: string, file: File): Promise<void> {
  const send = () => {
    const form = new FormData();
    form.append("image", file);
    return fetch(`/api/hotels/${encodeURIComponent(hotelId)}/photos`, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      body: form,
    });
  };
  let response = await send();
  if (response.status === 401) {
    if (await refreshSession()) response = await send();
    if (response.status === 401) {
      window.location.assign(loginUrl(window.location.pathname));
    }
  }
  if (!response.ok) throw await responseError(response);
}

/** Photos are stored as /api/hotels/photos/<file>; the last part is the id used to delete one. */
export function photoFileName(url: string): string {
  return url.split("/").pop() ?? url;
}

export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

export function photoProblem(file: File): string | null {
  if (!["image/jpeg", "image/png"].includes(file.type)) return "Choose a JPG or PNG image.";
  if (file.size > MAX_PHOTO_BYTES) return "Each photo can be at most 5 MB.";
  return null;
}
