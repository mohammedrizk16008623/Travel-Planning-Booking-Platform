import "server-only";

import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";

import type { FlightBookingDetail } from "./types";

/** Signs the traveller in (ACC-10 brings them back) and loads one of their bookings. */
export async function loadBooking(id: string, page: string): Promise<{ booking: FlightBookingDetail } | { error: string }> {
  await requireUser(`/flight-bookings/${encodeURIComponent(id)}${page}`, ["user"]);
  try {
    return { booking: await serverApi<FlightBookingDetail>(`/flight-bookings/${encodeURIComponent(id)}`) };
  } catch (error) {
    return { error: errorMessage(error) };
  }
}

/** A hold that is still open: Pending Payment with time left. */
export function holdOpen(booking: FlightBookingDetail): boolean {
  return booking.status === "Pending Payment" && booking.holdExpiresAt !== null && new Date(booking.holdExpiresAt).getTime() > Date.now();
}

/** FLT-26: a booking can be cancelled only before its first flight leaves. */
export function hasDeparted(booking: FlightBookingDetail): boolean {
  return new Date(booking.segments[0].departureTime).getTime() <= Date.now();
}

/** FLT-27: the legs that can still be changed (departing more than 10 minutes from now). */
export function changeableLegs(booking: FlightBookingDetail): ("outbound" | "return")[] {
  const soonest = Date.now() + 10 * 60_000;
  return booking.segments.flatMap((segment, index) =>
    new Date(segment.departureTime).getTime() > soonest ? [index === 1 ? ("return" as const) : ("outbound" as const)] : [],
  );
}

/** Today's date (UTC), for a date picker's minimum */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}
