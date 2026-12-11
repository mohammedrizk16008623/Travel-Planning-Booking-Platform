import type { CabinClass } from "./types";
export type QueryValue = string | string[] | undefined;
export type FlightSearchParams = Record<string, QueryValue>;
const first = (value: QueryValue) => Array.isArray(value) ? value[0] : value;
const integer = (value: string | undefined, fallback: number, minimum: number) => { const parsed = Number(value); return Number.isSafeInteger(parsed) && parsed >= minimum ? parsed : fallback; };
const cabinAliases: Record<string, CabinClass> = { economy: "Economy", premium_economy: "Premium Economy", "premium economy": "Premium Economy", business: "Business", first: "First" };
export interface NormalizedFlightSearch {
  departureAirport: string; arrivalAirport: string; departureDate: string; returnDate: string;
  adults: number; children: number; infants: number; cabinClass: CabinClass | ""; page: number; returnPage: number;
  minPrice: string; maxPrice: string; sortBy: "price" | "duration" | "departureTime";
  outboundFlight: string; outboundCabin: CabinClass | "";
}
export function normalizeFlightSearch(params: FlightSearchParams): NormalizedFlightSearch {
  const rawCabin = (first(params.cabinClass) ?? first(params.cabin) ?? "").trim();
  const rawOutboundCabin = (first(params.outboundCabin) ?? "").trim();
  const rawOutboundFlight = (first(params.outboundFlight) ?? "").trim();
  const sort = first(params.sortBy);
  return {
    departureAirport: (first(params.departureAirport) ?? first(params.from) ?? "").trim().toUpperCase(), arrivalAirport: (first(params.arrivalAirport) ?? first(params.to) ?? "").trim().toUpperCase(),
    departureDate: (first(params.departureDate) ?? first(params.depart) ?? "").trim(), returnDate: (first(params.returnDate) ?? first(params.return) ?? "").trim(),
    adults: integer(first(params.adults), 1, 1), children: integer(first(params.children), 0, 0), infants: integer(first(params.infants), 0, 0), cabinClass: cabinAliases[rawCabin.toLowerCase()] ?? "",
    page: integer(first(params.page), 1, 1), returnPage: integer(first(params.returnPage), 1, 1),
    minPrice: (first(params.minPrice) ?? "").trim(), maxPrice: (first(params.maxPrice) ?? "").trim(), sortBy: sort === "price" || sort === "duration" ? sort : "departureTime",
    outboundFlight: /^[a-f0-9]{24}$/i.test(rawOutboundFlight) ? rawOutboundFlight : "",
    outboundCabin: cabinAliases[rawOutboundCabin.toLowerCase()] ?? "",
  };
}
export function validateFlightSearch(search: NormalizedFlightSearch): string[] {
  const errors: string[] = [];
  if (!/^[A-Z]{3}$/.test(search.departureAirport)) errors.push("Choose a departure airport."); if (!/^[A-Z]{3}$/.test(search.arrivalAirport)) errors.push("Choose an arrival airport.");
  if (search.departureAirport && search.departureAirport === search.arrivalAirport) errors.push("Departure and arrival airports must be different."); if (!/^\d{4}-\d{2}-\d{2}$/.test(search.departureDate)) errors.push("Choose a departure date.");
  if (search.returnDate && search.returnDate < search.departureDate) errors.push("Return date cannot be before departure."); if (search.infants > search.adults) errors.push("Each infant must travel with an adult.");
  // FLT-22: a booking takes at most 9 travellers, infants included (MAX_PASSENGERS in the backend)
  if (search.adults + search.children + search.infants > 9) errors.push("At most 9 travellers per booking, infants included.");
  const min = search.minPrice === "" ? undefined : Number(search.minPrice); const max = search.maxPrice === "" ? undefined : Number(search.maxPrice);
  if (min !== undefined && (!Number.isFinite(min) || min < 0)) errors.push("Minimum price must be zero or more."); if (max !== undefined && (!Number.isFinite(max) || max < 0)) errors.push("Maximum price must be zero or more."); if (min !== undefined && max !== undefined && min > max) errors.push("Minimum price cannot exceed maximum price."); return errors;
}
export function backendSearchQuery(search: NormalizedFlightSearch): string {
  const query = new URLSearchParams({ departureAirport: search.departureAirport, arrivalAirport: search.arrivalAirport, departureDate: search.departureDate, adults: String(search.adults), children: String(search.children), infants: String(search.infants), sortBy: search.sortBy, page: String(search.page) });
  if (search.returnDate) { query.set("returnDate", search.returnDate); query.set("returnPage", String(search.returnPage)); } if (search.cabinClass) query.set("cabinClass", search.cabinClass); if (search.minPrice) query.set("minPrice", search.minPrice); if (search.maxPrice) query.set("maxPrice", search.maxPrice); return query.toString();
}
export function publicSearchQuery(search: NormalizedFlightSearch, overrides: Partial<Record<"page" | "returnPage", number>> = {}): string {
  const query = new URLSearchParams({ from: search.departureAirport, to: search.arrivalAirport, depart: search.departureDate, adults: String(search.adults), children: String(search.children), infants: String(search.infants), sortBy: search.sortBy, page: String(overrides.page ?? search.page) });
  if (search.returnDate) { query.set("return", search.returnDate); query.set("returnPage", String(overrides.returnPage ?? search.returnPage)); } if (search.cabinClass) query.set("cabin", search.cabinClass); if (search.minPrice) query.set("minPrice", search.minPrice); if (search.maxPrice) query.set("maxPrice", search.maxPrice);
  if (search.returnDate && search.outboundFlight && search.outboundCabin) { query.set("outboundFlight", search.outboundFlight); query.set("outboundCabin", search.outboundCabin); }
  return query.toString();
}
export function outboundSelectionHref(search: NormalizedFlightSearch, flightId: string, cabinClass: CabinClass): string {
  const query = new URLSearchParams(publicSearchQuery(search));
  query.set("outboundFlight", flightId);
  query.set("outboundCabin", cabinClass);
  query.set("returnPage", "1");
  return `/flights?${query.toString()}`;
}
export function roundTripBookingHref(search: NormalizedFlightSearch, returnFlightId: string, returnCabin: CabinClass): string | null {
  if (!search.returnDate || !search.outboundFlight || !search.outboundCabin) return null;
  return `/flight-bookings/new?${new URLSearchParams({
    flight: search.outboundFlight,
    cabin: search.outboundCabin,
    return: returnFlightId,
    returnCabin,
    adults: String(search.adults),
    children: String(search.children),
    infants: String(search.infants),
  })}`;
}
export function formatDuration(minutes: number): string { const total = Math.max(0, Math.round(minutes)); const hours = Math.floor(total / 60); return hours ? `${hours}h ${total % 60}m` : `${total}m`; }
