"use client";

import { refreshSession } from "@/features/platform/client";
import { responseError } from "@/features/platform/errors";
import { loginUrl } from "@/features/platform/navigation";

export { api } from "@/features/platform/client";

/**
 * Sends one image as multipart/form-data (ITN-12: field "image", JPG or PNG,
 * at most 5 MB). The shared api() only sends JSON, so this mirrors its
 * refresh-once-then-log-in handling of an expired session.
 */
export async function uploadImage<T>(path: string, file: File): Promise<T> {
  const send = () => {
    const body = new FormData();
    body.append("image", file);
    return fetch(`/api${path}`, { method: "POST", body, credentials: "same-origin", cache: "no-store" });
  };
  let response = await send();
  if (response.status === 401) {
    if (await refreshSession()) response = await send();
    if (response.status === 401) {
      window.location.assign(loginUrl(window.location.pathname + window.location.search));
    }
  }
  if (!response.ok) throw await responseError(response);
  return (await response.json()) as T;
}
