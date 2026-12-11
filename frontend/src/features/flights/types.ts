export interface AirlineProfile {
  id: string;
  name: string;
  code: string;
  logoUrl: string | null;
  isActive: boolean;
}

export interface Airport {
  iata: string;
  name: string;
  cityId: string;
  countryCode: string;
  timeZone: string;
}

export const CABIN_CLASSES = ["Economy", "Premium Economy", "Business", "First"] as const;
export type CabinClass = (typeof CABIN_CLASSES)[number];
export type FlightStatus = "Scheduled" | "Cancelled" | "Departed";
export interface LocalFlightTime { date: string; time: string; utcOffset?: string; timeZone?: string; }
export interface FlightCabin {
  id: string; cabinClass: CabinClass; price: number; availableSeats: number;
  totalSeats: number; currency: string; freeBaggageAllowance: number; maxWeightPerBagKg: number;
}
export interface FlightDetails {
  id: string; flightNumber: string; status: FlightStatus;
  airline: AirlineProfile; departureAirport: Airport; arrivalAirport: Airport;
  departureTimeUtc: string; arrivalTimeUtc: string;
  departureTimeLocal: LocalFlightTime; arrivalTimeLocal: LocalFlightTime;
  durationMinutes: number; currency: string; cabins: FlightCabin[];
  cancellationPolicy: { tiers: { daysBeforeDeparture: number; refundPercentage: number }[] } | null;
}
