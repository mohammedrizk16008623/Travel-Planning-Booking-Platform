/**
 * The official city list (GEN-12, Cities.csv). The backend checks every
 * hotel's city and country against the same reference data.
 */
export const CITIES = [
  { id: "cairo", name: "Cairo", countryCode: "EG", country: "Egypt" },
  { id: "dubai", name: "Dubai", countryCode: "AE", country: "United Arab Emirates" },
  { id: "frankfurt", name: "Frankfurt", countryCode: "DE", country: "Germany" },
  { id: "london", name: "London", countryCode: "GB", country: "United Kingdom" },
  { id: "new_york", name: "New York", countryCode: "US", country: "United States" },
  { id: "paris", name: "Paris", countryCode: "FR", country: "France" },
  { id: "riyadh", name: "Riyadh", countryCode: "SA", country: "Saudi Arabia" },
  { id: "tokyo", name: "Tokyo", countryCode: "JP", country: "Japan" },
] as const;

export const COUNTRIES = [...new Map(CITIES.map((c) => [c.countryCode, c.country])).entries()]
  .map(([code, name]) => ({ code, name }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function cityName(cityId: string): string {
  return CITIES.find((c) => c.id === cityId)?.name ?? cityId.replaceAll("_", " ");
}

export function countryName(code: string): string {
  return COUNTRIES.find((c) => c.code === code)?.name ?? code;
}

/** A calendar date `days` from today (UTC), as YYYY-MM-DD. */
export function isoDay(days = 0): string {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function shortDate(value: string): string {
  return value.slice(0, 10);
}

export function money(amount: number, currency: string): string {
  return `${amount.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${currency}`;
}

export function stars(count: number): string {
  return "★".repeat(count) + "☆".repeat(Math.max(0, 5 - count));
}

export function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}
