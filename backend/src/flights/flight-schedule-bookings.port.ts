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
}
