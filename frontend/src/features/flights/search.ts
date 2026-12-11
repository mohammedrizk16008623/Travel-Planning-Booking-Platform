export type QueryValue = string | string[] | undefined;
export type FlightSearchParams = Record<string, QueryValue>;
const first = (value: QueryValue) => Array.isArray(value) ? value[0] : value;
const positiveInteger = (value: string | undefined, fallback: number) => {
  const parsed = Number(value); return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : fallback;
};
export interface NormalizedFlightSearch {
  departureAirport: string; arrivalAirport: string; departureDate: string; adults: number; page: number;
}
export function normalizeFlightSearch(params: FlightSearchParams): NormalizedFlightSearch {
  return {
    departureAirport: (first(params.departureAirport) ?? first(params.from) ?? "").trim().toUpperCase(),
    arrivalAirport: (first(params.arrivalAirport) ?? first(params.to) ?? "").trim().toUpperCase(),
    departureDate: (first(params.departureDate) ?? first(params.depart) ?? "").trim(),
    adults: positiveInteger(first(params.adults), 1), page: positiveInteger(first(params.page), 1),
  };
}
export function validateFlightSearch(search: NormalizedFlightSearch): string[] {
  const errors: string[] = [];
  if (!/^[A-Z]{3}$/.test(search.departureAirport)) errors.push("Choose a departure airport.");
  if (!/^[A-Z]{3}$/.test(search.arrivalAirport)) errors.push("Choose an arrival airport.");
  if (search.departureAirport && search.departureAirport === search.arrivalAirport) errors.push("Departure and arrival airports must be different.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(search.departureDate)) errors.push("Choose a departure date.");
  return errors;
}
export function backendSearchQuery(search: NormalizedFlightSearch): string {
  return new URLSearchParams({ departureAirport: search.departureAirport, arrivalAirport: search.arrivalAirport, departureDate: search.departureDate, adults: String(search.adults), page: String(search.page) }).toString();
}
export function publicSearchQuery(search: NormalizedFlightSearch, page: number): string {
  return new URLSearchParams({ from: search.departureAirport, to: search.arrivalAirport, depart: search.departureDate, adults: String(search.adults), page: String(page) }).toString();
}
export function formatDuration(minutes: number): string { const total = Math.max(0, Math.round(minutes)); return `${Math.floor(total / 60)}h ${total % 60}m`; }
