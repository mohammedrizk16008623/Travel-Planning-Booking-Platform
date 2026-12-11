/** Injection token for the flight search that ITN-26 depends on. */
export const FLIGHT_SEARCH_PORT = 'ITINERARY_FLIGHT_SEARCH_PORT';

export type CabinClass = 'Economy' | 'Premium Economy' | 'Business' | 'First';

/** What ITN-26 asks the flight search for. */
export interface ItineraryFlightSearchRequest {
  /** IATA code of the chosen origin airport, e.g. 'CAI'. */
  originAirport: string;
  /** Every IATA code in the destination city (the city of day 1). */
  destinationAirports: string[];
  /** 'YYYY-MM-DD', the local date at the departure airport. */
  departureDate: string;
  /** 'YYYY-MM-DD' for a round trip; null for one-way. */
  returnDate: string | null;
  passengers: { adults: number; children: number; infants: number };
  cabin: CabinClass | null;
  page: number;
  /** Page of the return flights on a round trip. */
  returnPage: number;
}

/**
 * ITN-26 "reuses FLT-11 and FLT-12": the itineraries module does NOT search
 * flights itself. It only declares, through this port, what it needs from
 * the flight search, and depends on nothing else.
 *
 * - The flight search module (FLT-11/FLT-12, owned by another team member)
 *   provides an implementation under FLIGHT_SEARCH_PORT. A later adapter maps
 *   this request onto the real flight search, for example one call per
 *   destination airport, and applies all flight rules (seat availability,
 *   passenger types, cabin, past dates).
 * - The result is deliberately `unknown` and returned to the client
 *   unchanged, so itineraries never depends on the shape of flight results.
 * - Until an implementation is provided, GET /api/itineraries/:id/flights
 *   validates the request and then answers 503.
 */
export interface ItineraryFlightSearchPort {
  search(request: ItineraryFlightSearchRequest): Promise<unknown>;
}
