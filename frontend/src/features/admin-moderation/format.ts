export function textParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : "";
}

export function pageNumber(value: string | string[] | undefined): number {
  const page = Number(textParam(value));
  return Number.isSafeInteger(page) && page > 0 ? page : 1;
}

export function queryString(params: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") query.set(key, String(value));
  }
  return query.toString();
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function dateRangeError(from: string, to: string): string | undefined {
  if ((from && !validDate(from)) || (to && !validDate(to))) return "Enter valid calendar dates.";
  if (from && to && from > to) return "The start date must be on or before the end date.";
}

export function dateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown date";
  return `${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(date)} UTC`;
}

export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency, currencyDisplay: "code" }).format(amount);
}

export function readable(value: string): string {
  return value.replaceAll("_", " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
}

export const contentTypes = ["post", "comment", "review", "itinerary"] as const;
export const reportStatuses = ["open", "dismissed", "hidden", "deleted"] as const;

export function contentPath(type: string, id: string): string {
  return `/admin/content/${encodeURIComponent(type)}/${encodeURIComponent(id)}`;
}
