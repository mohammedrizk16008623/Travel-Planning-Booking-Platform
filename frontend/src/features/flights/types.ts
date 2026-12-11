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

export interface SearchCabin {
  id: string; cabinClass: CabinClass; price: number; availableSeats: number;
  adultFare?: number; childFare?: number; infantFare?: number; totalFare?: number;
}
export interface FlightSearchItem {
  id: string; flightNumber: string; departureAirport: string; arrivalAirport: string;
  departureTimeUtc: string; arrivalTimeUtc: string;
  departureTimeLocal: LocalFlightTime; arrivalTimeLocal: LocalFlightTime;
  departureTimeZone: string; arrivalTimeZone: string; currency: string;
  airline: { id: string; code: string; name: string }; cabins: SearchCabin[];
}
export interface FlightSearchPage {
  items: FlightSearchItem[]; page: number; pageSize: number; total: number; totalPages: number; message?: string;
}
export interface TypedPassengers { adults: number; children: number; infants: number; seatsRequired: number; fareUnits: number; }
export type FlightSearchResponse = (FlightSearchPage & { passengers?: TypedPassengers; tripType?: undefined }) | {
  tripType: "round-trip"; passengers: TypedPassengers; outbound: FlightSearchPage; return: FlightSearchPage; message?: string;
};
export interface SeatMap {
  bookingId: string; leg: "outbound" | "return"; flightNumber: string; cabinClass: string; departureTime: string;
  canSelect: boolean; reason: string | null; seatLetters: string; seatsFree: number;
  rows: { row: number; seats: { seat: string; status: "free" | "taken" | "mine"; passengerIndex: number | null }[] }[];
  passengers: { passengerIndex: number; name: string; type: "Adult" | "Child" | "Infant"; seat: string | null }[];
}
