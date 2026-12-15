import type { Role } from "@/features/platform/types";

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ListResult<T> {
  data: T[];
  pagination: Pagination;
}

export interface Account {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: "active" | "suspended" | "deactivated";
  createdAt: string;
}

/** A hotel or airline, GET /api/admin/providers. */
export interface Provider {
  id: string;
  type: "hotel" | "airline";
  name: string;
  code: string | null;
  cityId: string | null;
  countryCode: string | null;
  isActive: boolean;
  moderator: { id: string; name?: string; email?: string } | null;
}

interface AirportTime {
  date: string;
  time: string;
  utcOffset: string;
  timeZone: string;
}

export interface AdminBooking {
  id: string;
  type: "flight" | "hotel";
  reference: string | null;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  providerId: string | null;
  providerName: string | null;
  startDate: string;
  endDate: string;
  departureLocal?: AirportTime | null;
  arrivalLocal?: AirportTime | null;
  amount: number;
  currency: string | null;
  status: string;
  createdAt: string;
}

export type SearchParams = Record<string, string | string[] | undefined>;

export const roleLabels: Record<Role, string> = {
  user: "Traveller",
  admin: "Administrator",
  hotel_moderator: "Hotel moderator",
  airline_moderator: "Airline moderator",
};

export const bookingStatuses = [
  "Pending Payment",
  "Confirmed",
  "Completed",
  "Expired",
  "Cancelled",
] as const;