import type { Role } from "./types";

/** ACC-10: only allow local page URLs, including their query and fragment. */
export function safeReturnTo(value: unknown, fallback = "/account"): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return fallback;
  let decoded: string;
  try { decoded = decodeURIComponent(value); } catch { return fallback; }
  if (/[\\\u0000-\u0020]/.test(decoded) || decoded.startsWith("//")) return fallback;
  const url = new URL(value, "https://local.invalid");
  if (url.origin !== "https://local.invalid" || /^\/(?:api|login|register|session|logout|change-temporary-password|verify-email|reset-password|forgot-password)(?:\/|$)/.test(url.pathname)) return fallback;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function roleHome(role: Role): string {
  if (role === "admin") return "/admin";
  if (role === "hotel_moderator") return "/account/hotel";
  if (role === "airline_moderator") return "/account/airline";
  return "/account";
}

export function loginUrl(next: string): string {
  return `/login?next=${encodeURIComponent(safeReturnTo(next))}`;
}
