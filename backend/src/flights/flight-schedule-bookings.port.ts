import type { ClientSession, Types } from 'mongoose';

export const FLIGHT_SCHEDULE_BOOKING_READER = Symbol(
  'FLIGHT_SCHEDULE_BOOKING_READER',
);

/** The booking module supplies the recipients for the flight's current confirmed bookings. */
export interface FlightScheduleBookingReader {
  confirmedUserIds(
    flightId: Types.ObjectId,
    session: ClientSession,
  ): Promise<readonly Types.ObjectId[]>;

  /**
   * FLT-05, FLT-09, FLT-26: copy the new times onto the flight's open
   * bookings, so refunds, cancellation cut-offs and completion use them.
   */
  rescheduleBookings?(
    flightId: Types.ObjectId,
    times: { departureTime: Date; arrivalTime: Date },
    session: ClientSession,
  ): Promise<void>;

  /**
   * FLT-22: give the seats of holds that have run out back to their flights'
   * counters, so FLT-11 does not show them as taken until the next sweep.
   */
  releaseExpiredHolds?(): Promise<void>;
}
