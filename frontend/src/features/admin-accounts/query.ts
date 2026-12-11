import type { SearchParams } from "./types";

export function first(value: SearchParams[string]): string {
  return typeof value === "string" ? value : value?.[0] ?? "";
}

export function listQuery(params: SearchParams, keys: string[]): URLSearchParams {
  const query = new URLSearchParams();

  for (const key of keys) {
    const value = first(params[key]).trim();
    if (value) query.set(key, value);
  }

  const page = first(params.page);
  query.set("page", /^[1-9]\d{0,5}$/.test(page) ? page : "1");
  return query;
}

export function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unavailable";

  return date.toLocaleDateString("en-GB", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}