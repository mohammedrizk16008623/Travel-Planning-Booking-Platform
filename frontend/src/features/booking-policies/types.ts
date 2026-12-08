
export type BookingType = "hotel" | "flight";

export interface CancellationTierHotel {
  daysBeforeCheckIn: number;
  refundPercentage: number;
}

export interface HotelPolicy {
  checkInTime: string;
  checkOutTime: string;
  cancellationTiers: CancellationTierHotel[];
}

export interface CancellationTierFlight {
  hoursBeforeDeparture: number;
  refundPercentage: number;
}

export interface FlightPolicy {
  flightNumber: string;
  airlineName: string;
  baggage: {
    includedBags: number;
    maxKgPerBag: number;
    extraBagPrice: number;
    maxExtraBags: number;
  };
  cancellationTiers: CancellationTierFlight[];
}

export interface BookingPolicies {
  bookingType: BookingType;
  bookingId: string;
  status: string;
  holdExpiresAt: string | null;
  hotelPolicy?: HotelPolicy;
  flightPolicies?: FlightPolicy[];
  policyVersion: string | null;
  accepted: boolean;
  acceptedAt: string | null;
  canAccept: boolean;
}

export function isBookingType(value: string): value is BookingType {
  return value === "flight" || value === "hotel";
}

export function isBookingId(value: string): boolean {
  return /^[0-9a-fA-F]{24}$/.test(value);
}

export function holdExpired(expiresAt: string | null, now: number): boolean {
  if (!expiresAt) return true;

  const timestamp = Date.parse(expiresAt);
  return !Number.isFinite(timestamp) || timestamp <= now;
}

export function canSubmitAcceptance(
  policies: BookingPolicies,
  checked: boolean,
  now: number,
): boolean {
  const detailsAvailable =
    policies.bookingType === "hotel"
      ? !!policies.hotelPolicy
      : !!policies.flightPolicies?.length;

  return (
    checked &&
    detailsAvailable &&
    policies.canAccept &&
    !policies.accepted &&
    policies.status === "Pending Payment" &&
    !holdExpired(policies.holdExpiresAt, now)
  );
}
