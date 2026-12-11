"use client";

import { refreshSession } from "@/features/platform/client";
import { responseError } from "@/features/platform/errors";
import { loginUrl } from "@/features/platform/navigation";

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

/** Every ISO 3166-1 alpha-2 country the browser can name, for nationality. */
export function countryOptions(): { code: string; name: string }[] {
  const names = new Intl.DisplayNames(["en"], { type: "region" });
  // Regions and withdrawn codes the browser still names but ISO 3166-1 (and the backend) does not accept
  const notCountries = new Set([
    "EU", "EZ", "UN", "QO", "XA", "XB", "XK", "ZZ", "AC", "CP", "DG", "EA", "IC", "TA", "CQ",
    "AN", "BU", "CS", "DD", "DY", "FX", "HV", "NH", "RH", "SU", "TP", "UK", "VD", "YD", "YU", "ZR",
  ]);
  const list: { code: string; name: string }[] = [];
  for (let a = 65; a <= 90; a++) {
    for (let b = 65; b <= 90; b++) {
      const code = String.fromCharCode(a, b);
      if (notCountries.has(code)) continue;
      const name = names.of(code);
      if (name && name !== code) list.push({ code, name });
    }
  }
  return list.sort((x, y) => x.name.localeCompare(y.name));
}
