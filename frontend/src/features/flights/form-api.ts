"use client";

import { responseError } from "@/features/platform/errors";
import { refreshSession } from "@/features/platform/client";
import { loginUrl } from "@/features/platform/navigation";

export async function formApi<T>(path: string, method: "POST" | "PATCH", body: FormData): Promise<T> {
  const request = () => fetch(`/api${path}`, {
    method,
    credentials: "same-origin",
    cache: "no-store",
    body,
  });
  let response = await request();
  if (response.status === 401) {
    if (await refreshSession()) response = await request();
    if (response.status === 401) window.location.assign(loginUrl(window.location.pathname));
  }
  if (!response.ok) throw await responseError(response);
  return await response.json() as T;
}

