import type { ClientSession } from 'mongoose';

import { CabinClass } from './flight-bookings.constants';

/**
 * Injection token for what flight bookings need from the flights module
 * (airlines, airports, flights, cabins and airline policies: FLT-01 ..
 * FLT-09, owned by another team member).
 *
 * The booking services only use the shapes below. FlightsCatalogAdapter
 * (flights-catalog.adapter.ts) maps the team's flight, airline and airport
 * documents onto them; tests provide a fake. Without a provider, every
 * booking route that needs a flight answers 503.
 *
 * Seats: `capacity` is the TOTAL number of seats in the cabin. Flight
 * bookings work out the seats still free from the bookings themselves,
 * under a lock per flight cabin, and then copy the result into the flight's
 * own counters through `syncSeatCounters` (used by flight search and by
 * cabin edits).
 */
export const FLIGHT_CATALOG_PORT = 'FLIGHT_CATALOG_PORT';

export interface AirportInfo {
  /** IATA code, e.g. 'CAI'. */
  iata: string;
  name: string;
  city?: string;
  /** ISO 3166-1 alpha-2 code; a flight between two countries needs passports. */
  countryCode: string;
  /** IANA time zone from Airports.csv, e.g. 'Africa/Cairo'. */
  timeZone: string;
}

export interface CabinBaggageRules {
  /** Checked bags included in the fare, per passenger (infants excluded). */
  includedBags: number;
  /** Weight limit of one checked bag, in kg. */
  maxKgPerBag: number;
  /** Price of one extra checked bag, per passenger, per flight. */
  extraBagPrice: number;
  /** Most extra bags one passenger may add on this flight. */
  maxExtraBags: number;
}

export interface CabinForBooking {
  cabinClass: CabinClass;
  /** Total seats in this cabin (not "seats left"). */
  capacity: number;
  /** Price per passenger type for this flight, in the flight's currency. */
  fares: { adult: number; child: number; infant: number };
  baggage: CabinBaggageRules;
}

export interface CancellationTier {
  /** Applies when at least this many hours remain before departure. */
  hoursBeforeDeparture: number;
  /** 0 .. 100 */
  refundPercentage: number;
}

export interface FlightForBooking {
  id: string;
  airline: {
    id: string;
    name: string;
    code?: string;
    /**
     * ACC-13 / 6.1: the airline moderator assigned to this airline, or null.
     * Only that moderator may cancel the flight or see its bookings.
     */
    moderatorId?: string | null;
  };
  flightNumber: string;
  origin: AirportInfo;
  destination: AirportInfo;
  departureTime: Date;
  arrivalTime: Date;
  /**
   * Only scheduled flights before departure at active airlines are bookable.
   */
  bookable: boolean;
  /** 'Cancelled' once the airline cancelled it (FLT-06). */
  status: string;
  /** ISO 4217 currency of the fares, e.g. 'EGP'. */
  currency: string;
  cabins: CabinForBooking[];
  /** The airline's cancellation policy (FLT-09). */
  cancellationTiers: CancellationTier[];
}

export interface FlightCatalogPort {
  /** ACC-15: a confirmation session also serializes the check with deactivation. */
  airlinesActive(
    airlineIds: string[],
    session?: ClientSession,
  ): Promise<boolean>;

  /** null when no flight has this id. */
  findFlightForBooking(flightId: string): Promise<FlightForBooking | null>;

  /**
   * Optional: stores the seats booked (Confirmed or Completed) and held
   * (live holds) in one cabin, as counted by flight bookings, inside the
   * booking's transaction. Throws 409 if the cabin has fewer seats.
   * If mustDepartAfter is set, the flight must still be scheduled after it.
   */
  syncSeatCounters?(
    flightId: string,
    cabinClass: CabinClass,
    counts: { bookedSeats: number; heldSeats: number },
    session?: ClientSession,
    mustDepartAfter?: Date,
  ): Promise<void>;

  /**
   * FLT-06: set the flight's status to 'Cancelled' so it is no longer
   * bookable or shown in search. Must be idempotent. Flight bookings then
   * cancel and refund the bookings themselves.
   */
  markFlightCancelled(flightId: string): Promise<void>;
}
