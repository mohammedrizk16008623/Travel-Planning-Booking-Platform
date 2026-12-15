"use client";

import { refreshSession } from "@/features/platform/client";
import { responseError } from "@/features/platform/errors";
import { loginUrl } from "@/features/platform/navigation";
import { COUNTRIES } from "./countries";

/**
 * Downloads a file from the backend (the e-ticket PDF, the passenger CSV)
 * with the session cookie, refreshing an expired session once like api().
 */
export async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const request = () => fetch(`/api${path}`, { credentials: "same-origin", cache: "no-store" });
  let response = await request();
  if (response.status === 401) {
    if (await refreshSession()) response = await request();
    if (response.status === 401) {
      window.location.assign(loginUrl(window.location.pathname + window.location.search));
      return;
    }
  }
  if (!response.ok) throw await responseError(response);

  const named = /filename="?([^";]+)"?/i.exec(response.headers.get("content-disposition") ?? "")?.[1];
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = named ?? fallbackName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** Every ISO 3166-1 alpha-2 country, for nationality (a fixed list: see countries.ts). */
export function countryOptions(): { code: string; name: string }[] {
  return COUNTRIES.map(([code, name]) => ({ code, name }));
}
