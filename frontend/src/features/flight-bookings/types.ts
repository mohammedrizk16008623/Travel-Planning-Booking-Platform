
import type {
  BookingRefundStatus,
} from "@/features/refunds/types";

export type FlightBookingGroup =
  | "upcoming"
  | "pending"
  | "past"
  | "cancelled";

export interface FlightLocalTime {
  date: string;
  time: string;
  utcOffset: string;
  timeZone: string;
}

export interface FlightBookingSummary {
  id: string;
  bookingReference: string | null;
  status: string;
  tripType: "one-way" | "round-trip";
  route: string;
  flightNumbers: string[];
  departureLocal: FlightLocalTime;
  totalPrice: number;
  currency: string;
}

export interface FlightBookingList {
  group: FlightBookingGroup;
  items: FlightBookingSummary[];
  counts: Record<FlightBookingGroup, number>;
  meta: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
  };
}

export interface FlightBookingDetail {
  id: string;
  bookingReference: string | null;
  status: string;
  tripType: "one-way" | "round-trip";

  segments: {
    flightId: string;
    airline: {
      id: string;
      name: string;
    };
    flightNumber: string;
    cabinClass: string;
    origin: {
      iata: string;
    };
    destination: {
      iata: string;
    };
    departureLocal: FlightLocalTime;
    arrivalLocal: FlightLocalTime;
  }[];

  price: {
    currency: string;
    totalPrice: number;
    fareTotal: number;
    baggageTotal: number;
  };

  cancellation: {
    cancelledAt: string | null;
    cancelledBy: string | null;
    reason: string | null;
    refundPercentage: number;
    refundAmount: number;
    refundStatus: BookingRefundStatus;
    refundId: string | null;
  } | null;

  createdAt: string;
}
