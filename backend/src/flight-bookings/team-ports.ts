import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';

import type { FlightScheduleBookingReader } from '../flights/flight-schedule-bookings.port';
import type {
  ItineraryFlightBookingsPort,
  LinkableFlightBooking,
} from '../itineraries/flight-bookings.port';
import { FlightBookingStatus } from './flight-bookings.constants';
import { FlightBookingsService } from './flight-bookings.service';
import {
  FlightBooking,
  FlightBookingDocument,
} from './schemas/flight-booking.schema';

/**
 * ITN-27 (itineraries) links a user's own flight booking to an itinerary
 * day. Provided under FLIGHT_BOOKINGS_PORT.
 */
@Injectable()
export class ItineraryFlightBookingsReader implements ItineraryFlightBookingsPort {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookingModel: Model<FlightBookingDocument>,
  ) {}

  async findMine(
    userId: string,
    bookingId: string,
  ): Promise<LinkableFlightBooking | null> {
    if (!Types.ObjectId.isValid(bookingId) || !Types.ObjectId.isValid(userId)) {
      return null;
    }
    const booking = await this.bookingModel
      .findOne({
        _id: new Types.ObjectId(bookingId),
        userId: new Types.ObjectId(userId),
      })
      .lean()
      .exec();
    if (!booking) return null;

    // "CAI -> CDG, 1 Mar"; a round trip reads "CAI -> CDG -> CAI, 1 Mar".
    const first = booking.segments[0];
    const route = [
      first.origin.iata,
      ...booking.segments.map((s) => s.destination.iata),
    ].join(' -> ');
    const day = new Intl.DateTimeFormat('en-GB', {
      timeZone: first.origin.timeZone,
      day: 'numeric',
      month: 'short',
    }).format(first.departureTime);
    return {
      status: booking.status,
      // PAY-04: stored in the platform currency.
      totalPrice: booking.totalPrice,
      bookingReference: booking.bookingReference ?? null,
      label: `${route}, ${day}`,
    };
  }
}

/**
 * The flights module (FLT-05 schedule changes) notifies the travellers of a
 * flight whose times change. Provided under FLIGHT_SCHEDULE_BOOKING_READER.
 */
@Injectable()
export class FlightScheduleBookingsReader implements FlightScheduleBookingReader {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookingModel: Model<FlightBookingDocument>,
    @Optional() private readonly bookings?: FlightBookingsService,
  ) {}

  /** FLT-22: the same release the once-a-minute sweep does, on demand. */
  async releaseExpiredHolds(): Promise<void> {
    await this.bookings?.expireStaleHolds();
  }

  async confirmedUserIds(
    flightId: Types.ObjectId,
    session: ClientSession,
  ): Promise<readonly Types.ObjectId[]> {
    const rows = await this.bookingModel
      .find({ flightIds: flightId, status: FlightBookingStatus.CONFIRMED })
      .select('userId')
      .session(session)
      .lean()
      .exec();
    const unique = new Map(rows.map((r) => [r.userId.toString(), r.userId]));
    return [...unique.values()];
  }

  /**
   * FLT-05, FLT-09, FLT-26: the open bookings of a rescheduled flight take
   * its new times, on the leg and on the booking's first departure and last
   * arrival, so the refund tier, the cancellation cut-off and the Completed
   * sweep follow the real schedule.
   */
  async rescheduleBookings(
    flightId: Types.ObjectId,
    times: { departureTime: Date; arrivalTime: Date },
    session: ClientSession,
  ): Promise<void> {
    const bookings = await this.bookingModel
      .find({
        flightIds: flightId,
        $or: [
          { status: FlightBookingStatus.CONFIRMED },
          {
            status: FlightBookingStatus.PENDING_PAYMENT,
            holdExpiresAt: { $gt: new Date() },
          },
        ],
      })
      .select('segments')
      .session(session)
      .lean()
      .exec();
    if (bookings.length === 0) return;
    await this.bookingModel.bulkWrite(
      bookings.map((booking) => {
        const segments = booking.segments.map((segment) =>
          segment.flightId.equals(flightId)
            ? { ...segment, ...times }
            : segment,
        );
        // Throw before bulkWrite so the enclosing schedule transaction
        // rolls back the flight edit and sends no change notifications.
        const [outbound, inbound] = segments;
        if (inbound && inbound.departureTime <= outbound.arrivalTime) {
          throw new ConflictException(
            'This change would leave a return flight departing before or at the outbound arrival. Choose different times.',
          );
        }
        return {
          updateOne: {
            filter: { _id: booking._id },
            update: {
              $set: {
                'segments.$[leg].departureTime': times.departureTime,
                'segments.$[leg].arrivalTime': times.arrivalTime,
                departureTime: segments[0].departureTime,
                arrivalTime: segments[segments.length - 1].arrivalTime,
              },
            },
            arrayFilters: [{ 'leg.flightId': flightId }],
          },
        };
      }),
      { session },
    );
  }
}
