/**
 * Response shapes of the flight-booking routes, copied from the backend's
 * flight-bookings/flight-booking.view.ts and airline-flight-bookings.service.ts.
 * Keep them in step with those files.
 */
import type { BookingRefundStatus } from "@/features/refunds/types";

export type FlightBookingGroup = "upcoming" | "pending" | "past" | "cancelled";

export type FlightBookingStatus = "Pending Payment" | "Confirmed" | "Completed" | "Expired" | "Cancelled";

export type CabinClass = "Economy" | "Premium Economy" | "Business" | "First";

export type PassengerType = "adult" | "child" | "infant";

export interface PassengerCounts {
  adults: number;
  children: number;
  infants: number;
}

export interface PageMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

/** A time at the airport, in the airport's own time zone (GEN-06). */
export interface FlightLocalTime {
  date: string;
  time: string;
  utcOffset: string;
  timeZone: string;
}

export interface AirportSnapshot {
  iata: string;
  name: string;
  city?: string;
  countryCode: string;
  timeZone: string;
}

export interface FlightBookingSummary {
  id: string;
  bookingReference: string | null;
  status: FlightBookingStatus;
  tripType: "one-way" | "round-trip";
  route: string;
  flightNumbers: string[];
  cabinClasses?: CabinClass[];
  departureTime: string;
  departureLocal: FlightLocalTime;
  returnDepartureLocal: FlightLocalTime | null;
  passengerCounts: PassengerCounts;
  totalPrice: number;
  currency: string;
  holdExpiresAt: string | null;
  createdAt: string;
}

export interface FlightBookingList {
  group: FlightBookingGroup;
  items: FlightBookingSummary[];
  counts: Record<FlightBookingGroup, number>;
  meta: PageMeta;
}

export interface BookedSegment {
  flightId: string;
  airline: { id: string; name: string };
  flightNumber: string;
  cabinClass: CabinClass;
  origin: AirportSnapshot;
  destination: AirportSnapshot;
  departureTime: string;
  arrivalTime: string;
  departureLocal: FlightLocalTime;
  arrivalLocal: FlightLocalTime;
  seats: { passengerIndex: number; seat: string }[];
}

export interface BookedPassenger {
  type: PassengerType;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  nationality: string;
  passportNumber: string | null;
  passportExpiry: string | null;
  extraBags: number;
  /** FLT-19: the extra bags' total kg, null without extra bags */
  extraBagsWeightKg: number | null;
  ticketNumber: string | null;
}

export interface BaggageRules {
  includedBags: number;
  maxKgPerBag: number;
  extraBagPrice: number;
  maxExtraBags: number;
}

export interface CancellationTier {
  hoursBeforeDeparture: number;
  refundPercentage: number;
}

export interface FlightBookingDetail {
  id: string;
  confirmationPath: string;
  bookingReference: string | null;
  status: FlightBookingStatus;
  tripType: "one-way" | "round-trip";
  segments: BookedSegment[];
  passengerCounts: PassengerCounts;
  passengers: BookedPassenger[];
  price: {
    currency: string;
    segments: {
      flightNumber: string;
      cabinClass: CabinClass;
      farePerPassenger: { adult: number; child: number; infant: number };
      fareTotal: number;
      extraBagPrice: number;
      baggageTotal: number;
    }[];
    fareTotal: number;
    baggageTotal: number;
    totalPrice: number;
  };
  policies: {
    flightNumber: string;
    baggage: BaggageRules;
    /** Highest threshold first */
    cancellationTiers: CancellationTier[];
  }[];
  holdExpiresAt: string | null;
  detailsSubmittedAt: string | null;
  policiesAcceptedAt: string | null;
  nextStep: string | null;
  confirmedAt: string | null;
  cancellation: {
    cancelledAt: string | null;
    cancelledBy: string | null;
    reason: string | null;
    refundPercentage: number;
    refundAmount: number;
    refundStatus: BookingRefundStatus;
    refundId: string | null;
  } | null;
  /** FLT-27: a dearer change waiting for its fare difference */
  pendingChange?: PendingFlightChange | null;
  /** FLT-27: changes already applied, oldest first */
  changes?: FlightChangeRecord[];
  createdAt: string;
}

export type ChangeLeg = "outbound" | "return";

/** One flight of a change record (FLT-27) */
export interface ChangedFlight {
  flightId: string;
  flightNumber: string;
  cabinClass: CabinClass;
  departureTime: string;
  total: number;
}

export interface FlightChangeRecord {
  changedAt: string;
  leg: ChangeLeg;
  from: ChangedFlight;
  to: ChangedFlight;
  priceDifference: number;
  refundAmount: number;
  refundStatus: BookingRefundStatus;
  refundId: string | null;
}

export interface PendingFlightChange {
  leg: ChangeLeg;
  replaces: string;
  newFlight: BookedSegment;
  policies: FlightBookingDetail["policies"][number];
  amountDue: number;
  currency: string;
  expiresAt: string;
}

/** PATCH /api/flight-bookings/:id/change-flight (FLT-27) */
export interface FlightChangeResult {
  result: "changed" | "awaiting_payment";
  amountDue: number;
  refundAmount: number;
  currency: string;
  expiresAt: string | null;
  booking: FlightBookingDetail;
}

/** One flight of GET /api/flights/search, as the change page uses it */
export interface SearchFlight {
  id: string;
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departureTimeUtc: string;
  arrivalTimeUtc: string;
  departureTimeLocal: string;
  arrivalTimeLocal: string;
  currency: string;
  airline: { id: string; code: string; name: string };
  cancellationTiers: CancellationTier[];
  cabins: {
    id: string;
    cabinClass: CabinClass;
    price: number;
    availableSeats: number;
    totalFare: number;
    baggage: BaggageRules;
  }[];
}

/** GET /api/flight-bookings/:id/cancellation-preview (FLT-26) */
export interface CancellationPreview {
  bookingId: string;
  currency: string;
  totalPaid: number;
  refundAmount: number;
  refundPercentage: number;
  segments: {
    flightNumber: string;
    hoursBeforeDeparture: number;
    paid: number;
    refundPercentage: number;
    refundAmount: number;
  }[];
}

/** GET /api/flight-bookings/:id/confirmation (FLT-23) */
export interface FlightConfirmation {
  status: FlightBookingStatus;
  ticket: FlightTicket | null;
}

export interface FlightTicket {
  bookingReference: string;
  status: FlightBookingStatus;
  issuedAt: string;
  passengers: { name: string; type: PassengerType; ticketNumber: string; extraBags: number; extraBagsWeightKg: number | null }[];
  flights: (BookedSegment & { baggageAllowance: { includedBags: number; maxKgPerBag: number } })[];
  totalPaid: number;
  currency: string;
}

export interface FlightAirport {
  iata: string;
  name: string;
  cityId: string;
  countryCode: string;
  timeZone: string;
}

/** GET /api/flights/:id (FLT-17, Safty's public flight details) */
export interface FlightDetails {
  id: string;
  flightNumber: string;
  status: string;
  airline: { id: string; name: string; code: string; logoUrl: string | null; isActive: boolean };
  departureAirport: FlightAirport;
  arrivalAirport: FlightAirport;
  departureTimeUtc: string;
  arrivalTimeUtc: string;
  departureTimeLocal: string;
  arrivalTimeLocal: string;
  durationMinutes: number;
  currency: string;
  cabins: {
    id: string;
    cabinClass: CabinClass;
    totalSeats: number;
    price: number;
    currency: string;
    freeBaggageAllowance: number;
    maxWeightPerBagKg: number;
    availableSeats: number;
  }[];
  cancellationPolicy: { tiers: { daysBeforeDeparture: number; refundPercentage: number }[] } | null;
}

// --- Airline moderator (FLT-06, FLT-09, FLT-29) ---

/** GET /api/airlines/mine */
export interface MyAirline {
  id: string;
  name: string;
  code: string;
  logoUrl: string | null;
  isActive: boolean;
  baggagePolicy: { extraBagPrice: number; maxExtraBagsPerPassenger: number } | null;
  cancellationPolicy: { tiers: { daysBeforeDeparture: number; refundPercentage: number }[] } | null;
}

/** GET /api/flights/mine */
export interface MyFlightList {
  when: "upcoming" | "past";
  items: {
    id: string;
    airlineId: string;
    flightNumber: string;
    departureAirport: string;
    arrivalAirport: string;
    departureTimeUtc: string;
    arrivalTimeUtc: string;
    departureLocalDate: string;
    status: string;
    hasBookings: boolean;
    cabins: { cabinClass: CabinClass; totalSeats: number; bookedSeats: number; heldSeats: number; seatsRemaining: number }[];
  }[];
  meta: PageMeta;
}

/** GET /api/flights/:id/bookings */
export interface AirlineFlightBookings {
  flight: {
    id: string;
    airline: { id: string; name: string };
    flightNumber: string;
    origin: string;
    destination: string;
    departureTime: string;
    departureLocal: FlightLocalTime;
    status: string;
  };
  seats: { cabinClass: CabinClass; capacity: number; taken: number; left: number }[];
  items: {
    id: string;
    bookingReference: string | null;
    status: FlightBookingStatus;
    cabinClass: CabinClass | null;
    passengerCounts: PassengerCounts;
    seats: number;
    passengers: { type: PassengerType; firstName: string; lastName: string; ticketNumber: string | null; extraBags: number; extraBagsWeightKg: number | null }[];
    amountForThisFlight: number;
    currency: string;
    holdExpiresAt: string | null;
    createdAt: string;
    confirmedAt: string | null;
    cancelledAt: string | null;
    cancelledBy: string | null;
  }[];
  meta: PageMeta;
}

/** POST /api/flights/:id/cancel */
export interface FlightCancelled {
  flightId: string;
  flightNumber: string;
  status: "Cancelled";
  reason: string;
  cancelledBookings: number;
  releasedHolds: number;
  refundTotal: number;
  currency: string;
}
