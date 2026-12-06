"use client";

import { responseError } from "./errors";
import { loginUrl } from "./navigation";

let refreshPending: Promise<boolean> | undefined;

/** Only refresh on an authenticated request, never on a background timer. */
export function refreshSession(): Promise<boolean> {
  if (!refreshPending) {
    refreshPending = fetch("/api/auth/refresh", { method: "POST", credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        if (response.status >= 500) throw await responseError(response);
        return response.ok;
      })
      .finally(() => { refreshPending = undefined; });
  }
  return refreshPending;
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  const request = () => fetch(`/api${path}`, {
    method: options.method ?? "GET",
    credentials: "same-origin",
    cache: "no-store",
    headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  let response = await request();
  // Login failures must not be mistaken for an expired session.
  const protectedRequest = !path.startsWith("/auth/") || path === "/auth/change-password" || path === "/auth/me";
  if (response.status === 401 && protectedRequest) {
    if (await refreshSession()) response = await request();
    if (response.status === 401) {
      window.location.assign(loginUrl(window.location.pathname + window.location.search + window.location.hash));
    }
  }
  if (!response.ok) throw await responseError(response);
  return response.status === 204 ? undefined as T : await response.json() as T;
}
