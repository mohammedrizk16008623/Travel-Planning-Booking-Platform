import type { ContentType, ReportStatus, Resolution } from "./types";

export const contentTypes: readonly ContentType[] = ["post", "comment", "review", "itinerary"];
export const reportStatuses: readonly ReportStatus[] = ["open", "dismissed", "hidden", "deleted"];

export const resolutionResults: Record<Resolution, { status: ReportStatus; message: string }> = {
  dismiss: { status: "dismissed", message: "Report dismissed." },
  hide: { status: "hidden", message: "Content hidden." },
  delete: { status: "deleted", message: "Content deleted." },
};

export function isContentType(value: string): value is ContentType {
  return contentTypes.some((type) => type === value);
}

export function isContentId(value: string): boolean {
  return /^[a-f\d]{24}$/i.test(value);
}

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

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function dateRangeError(from: string, to: string): string | undefined {
  if ((from && !validDate(from)) || (to && !validDate(to))) {
    return "Enter valid calendar dates.";
  }
  if (from && to && from > to) {
    return "The start date must be on or before the end date.";
  }
}

export function dateTime(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Unknown date";

  const formatted = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date);

  return `${formatted} UTC`;
}

export function money(amount: number, currency: string): string {
  return new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency,
    currencyDisplay: "code",
  }).format(amount);
}

export function readable(value: string): string {
  return value.replaceAll("_", " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
}

export function contentPath(type: ContentType, id: string): string {
  return `/admin/content/${type}/${encodeURIComponent(id)}`;
}