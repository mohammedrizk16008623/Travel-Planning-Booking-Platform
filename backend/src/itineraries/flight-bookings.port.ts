/** Injection token for the flight bookings that ITN-27 depends on. */
export const FLIGHT_BOOKINGS_PORT = 'ITINERARY_FLIGHT_BOOKINGS_PORT';

/** What ITN-27 needs to know about one of the user's flight bookings. */
export interface LinkableFlightBooking {
  /** GEN-11 status, e.g. 'Confirmed'. */
  status: string;
  /** Total price in the platform currency (PAY-04). */
  totalPrice: number;
  bookingReference: string | null;
  /** Short description shown on the itinerary, e.g. "CAI -> CDG, 1 Mar". */
  label: string;
}

/**
 * ITN-27 links "booked flights and hotels" to itinerary days. Flight
 * bookings (FLT-19/FLT-23) belong to another team member and do not exist
 * yet, so itineraries only declares here what it needs from them.
 *
 * The flight bookings module provides an implementation under
 * FLIGHT_BOOKINGS_PORT later. `findMine` must return the booking only if it
 * belongs to `userId` (null otherwise). Until it is provided, linking a
 * flight booking answers 503 after validation.
 */
export interface ItineraryFlightBookingsPort {
  findMine(
    userId: string,
    bookingId: string,
  ): Promise<LinkableFlightBooking | null>;
}
