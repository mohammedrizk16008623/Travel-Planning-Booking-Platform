import type { City, Country } from "./types";

/** 1234.5 EUR → "€1,234.50" (JPY with no decimals, and so on) */
export function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
}

/** "2027-03-01" → "Mon 1 Mar 2027" (dates are calendar dates, read as UTC) */
export function longDate(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "2027-03-01" → "1 Mar" */
export function shortDate(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

/**
 * "2027-01-10T08:00:00" → "10 Jan, 08:00": a wall-clock time at the airport,
 * shown as given (never converted to the viewer's time zone)
 */
export function localDateTime(value: string): string {
  return `${shortDate(value.slice(0, 10))}, ${value.slice(11, 16)}`;
}

export function dateRange(start: string, end: string | null): string {
  return end && end !== start ? `${shortDate(start)} – ${longDate(end)}` : longDate(start);
}

/** Display names for stored codes and ids, falling back to the code itself */
export function namer(countries: Country[], cities: City[]) {
  const countryNames = new Map(countries.map((c) => [c.code, c.name]));
  const cityNames = new Map(cities.map((c) => [c.id, c.name]));
  return {
    country: (code: string) => countryNames.get(code) ?? code,
    city: (id: string) => cityNames.get(id) ?? id,
  };
}

/** The distinct currencies of the seeded countries, sorted */
export function currenciesOf(countries: Country[]): string[] {
  return [...new Set(countries.map((c) => c.currency))].sort();
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}
