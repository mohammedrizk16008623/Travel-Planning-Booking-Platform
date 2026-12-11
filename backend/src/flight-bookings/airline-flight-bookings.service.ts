import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { FlightNotifier } from './flight-notifier';
import { toCsv } from './csv';
import { CancelFlightDto } from './dto/cancel-flight.dto';
import { ListFlightBookingsForAirlineQueryDto } from './dto/list-flight-bookings-for-airline-query.dto';
import {
  FlightBookingStatus,
  PAGE_SIZE,
  PassengerType,
} from './flight-bookings.constants';
import { cabinKeys, FlightBookingsService } from './flight-bookings.service';
import {
  localDate,
  localTime,
  round2,
  toObjectId,
} from './flight-booking.rules';
import type { StoredBooking } from './flight-booking.view';
import { FLIGHT_CATALOG_PORT } from './flight-catalog.port';
import type {
  FlightCatalogPort,
  FlightForBooking,
} from './flight-catalog.port';
import { MyFlightBookingsService } from './my-flight-bookings.service';
import {
  FlightBooking,
  FlightBookingDocument,
} from './schemas/flight-booking.schema';

const DEFAULT_REASON = 'Cancelled by the airline';

/**
 * Airline moderator side of flight bookings: FLT-06 (cancel a flight and
 * everything booked on it) and FLT-29 (a flight's bookings and passenger
 * list). A moderator only ever reaches flights of the airline assigned to
 * them (6.1 ownership rule, as for hotels).
 */
@Injectable()
export class AirlineFlightBookingsService {
  private readonly logger = new Logger(AirlineFlightBookingsService.name);

  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookingModel: Model<FlightBookingDocument>,
    private readonly bookings: FlightBookingsService,
    private readonly myBookings: MyFlightBookingsService,
    private readonly notifications: FlightNotifier,
    @Optional()
    @Inject(FLIGHT_CATALOG_PORT)
    private readonly catalog?: FlightCatalogPort,
  ) {}

  // ==========================================================================
  // FLT-06
  // ==========================================================================

  /**
   * POST /api/flights/:id/cancel
   *
   * 1. The flights module marks the flight Cancelled (no more holds).
   * 2. Holds on the flight expire at once, releasing their seats.
   * 3. Every Confirmed booking on it is cancelled with a 100% refund of the
   *    booking (the airline cancelled, so no fee applies).
   * 4. Every affected traveller gets an in-app notification (GEN-01).
   *
   * Safe to call again (e.g. after a failure half way): bookings already
   * cancelled are skipped, so a second call finishes the job.
   */
  async cancelFlight(
    moderatorId: string,
    flightId: string,
    dto: CancelFlightDto,
  ) {
    const catalog = this.requireCatalog();
    const flight = await this.ownedFlight(moderatorId, flightId);
    const now = new Date();
    if (flight.departureTime <= now) {
      throw new BadRequestException(
        'A flight can only be cancelled before it departs.',
      );
    }
    const reason = dto.reason ?? DEFAULT_REASON;
    const id = toObjectId(flightId, 'flight id');
    const day = localDate(flight.departureTime, flight.origin.timeZone);

    await catalog.markFlightCancelled(flightId);

    // Holds: release the seats and tell the users who were mid-booking.
    const holds = await this.bookingModel
      .find({ flightIds: id, status: FlightBookingStatus.PENDING_PAYMENT })
      .select('userId holdExpiresAt segments.flightId segments.cabinClass')
      .lean()
      .exec();
    if (holds.length > 0) {
      await this.bookingModel.updateMany(
        {
          _id: { $in: holds.map((h) => h._id) },
          status: FlightBookingStatus.PENDING_PAYMENT,
        },
        {
          // End the hold now when its flight is withdrawn (FLT-06). Keep
          // the recorded deadline and the Expired status consistent (GEN-11).
          $min: { holdExpiresAt: now },
          $set: {
            status: FlightBookingStatus.EXPIRED,
            cancellationReason: reason,
          },
        },
      );
      const liveHolders = holds
        .filter((h) => h.holdExpiresAt && h.holdExpiresAt > now)
        .map((h) => h.userId.toString());
      if (liveHolders.length > 0) {
        await this.notifications.notifyMany(
          liveHolders,
          {
            type: 'flight_cancelled',
            title: 'Flight cancelled',
            message: `${flight.airline.name} cancelled flight ${flight.flightNumber} on ${day} (${reason}). Your seat hold was released and you were not charged.`,
            data: { flightId },
          },
          `flight_cancelled:${flightId}`,
        );
      }
    }

    // Confirmed bookings: cancel and refund one by one, each atomically, so
    // a booking the user cancels at the same moment is never refunded twice.
    const confirmed = await this.bookingModel
      .find({ flightIds: id, status: FlightBookingStatus.CONFIRMED })
      .lean()
      .exec();
    let cancelledBookings = 0;
    let refundTotal = 0;
    for (const booking of confirmed) {
      // FLT-06: the airline cancelled, so the traveller gets everything
      // back (100%), whichever flight of the booking was cancelled
      const refundAmount = round2(booking.totalPrice);
      const updated = await this.bookingModel
        .findOneAndUpdate(
          { _id: booking._id, status: FlightBookingStatus.CONFIRMED },
          {
            $set: {
              status: FlightBookingStatus.CANCELLED,
              cancelledAt: now,
              cancelledBy: 'airline',
              cancellationReason: reason,
              refundPercentage:
                booking.totalPrice > 0
                  ? round2((refundAmount / booking.totalPrice) * 100)
                  : 0,
              refundAmount,
              refundStatus: refundAmount > 0 ? 'Pending' : 'None',
            },
          },
          { new: true },
        )
        .lean()
        .exec();
      if (!updated) continue;
      cancelledBookings += 1;
      refundTotal += refundAmount;

      let result = updated as StoredBooking;
      if (refundAmount > 0) {
        result = await this.myBookings.requestRefund(result);
      }
      await this.notifications.notify(
        result.userId.toString(),
        {
          type: 'flight_cancelled',
          title: 'Flight cancelled',
          message: `${flight.airline.name} cancelled flight ${flight.flightNumber} on ${day} (${reason}). Booking ${result.bookingReference} was cancelled. The refund status is ${result.refundStatus.toLowerCase()}.`,
          data: {
            flightId,
            bookingId: result._id.toString(),
            bookingReference: result.bookingReference,
            refundAmount,
            refundStatus: result.refundStatus,
          },
        },
        `flight_cancelled:${flightId}:${result._id.toString()}`,
      );
    }

    // Seats of every affected cabin (also the other flight of a round
    // trip) go back to the flights' counters.
    await this.bookings.refreshSeatCounters([
      ...holds.flatMap(cabinKeys),
      ...confirmed.flatMap(cabinKeys),
    ]);

    // GEN-07 audit logs record admin actions only, so the moderator's
    // action is written to the server log.
    this.logger.log(
      `FLT-06: moderator ${moderatorId} cancelled flight ${flightId} (${flight.flightNumber}); ${cancelledBookings} booking(s) cancelled, ${holds.length} hold(s) released.`,
    );

    return {
      flightId,
      flightNumber: flight.flightNumber,
      status: 'Cancelled',
      reason,
      cancelledBookings,
      releasedHolds: holds.length,
      refundTotal: round2(refundTotal),
      currency: flight.currency,
    };
  }

  // ==========================================================================
  // FLT-29
  // ==========================================================================

  /** GET /api/flights/:id/bookings */
  async listFlightBookings(
    moderatorId: string,
    flightId: string,
    query: ListFlightBookingsForAirlineQueryDto,
  ) {
    const flight = await this.ownedFlight(moderatorId, flightId);
    await this.bookings.syncLifecycle();
    const id = toObjectId(flightId, 'flight id');
    const filter = {
      flightIds: id,
      status: query.status ?? { $ne: FlightBookingStatus.EXPIRED },
    };
    const page = query.page;
    const [rows, totalItems, taken] = await Promise.all([
      this.bookingModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .lean()
        .exec(),
      this.bookingModel.countDocuments(filter).exec(),
      this.bookings.seatsTakenByFlight([flightId]),
    ]);

    return {
      flight: flightView(flight),
      seats: flight.cabins.map((cabin) => {
        const used = taken[flightId]?.[cabin.cabinClass] ?? 0;
        return {
          cabinClass: cabin.cabinClass,
          capacity: cabin.capacity,
          taken: used,
          left: Math.max(cabin.capacity - used, 0),
        };
      }),
      items: rows.map((row) => airlineBookingView(row, flightId)),
      meta: {
        page,
        pageSize: PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / PAGE_SIZE),
      },
    };
  }

  /**
   * GET /api/flights/:id/passengers/export
   *
   * Every ticketed passenger (Confirmed or Completed bookings) on the
   * flight, sorted by name, as CSV.
   */
  async exportPassengers(moderatorId: string, flightId: string) {
    const flight = await this.ownedFlight(moderatorId, flightId);
    await this.bookings.syncLifecycle();
    const rows = await this.bookingModel
      .find({
        flightIds: toObjectId(flightId, 'flight id'),
        status: {
          $in: [FlightBookingStatus.CONFIRMED, FlightBookingStatus.COMPLETED],
        },
      })
      .lean()
      .exec();

    const passengers = rows.flatMap((booking) => {
      const segment = booking.segments.find(
        (s) => s.flightId.toString() === flightId,
      );
      return booking.passengers.map((p) => ({ booking, segment, p }));
    });
    passengers.sort(
      (a, b) =>
        a.p.lastName.localeCompare(b.p.lastName) ||
        a.p.firstName.localeCompare(b.p.firstName),
    );

    const csv = toCsv([
      [
        'Booking Reference',
        'Ticket Number',
        'Last Name',
        'First Name',
        'Passenger Type',
        'Date of Birth',
        'Nationality',
        'Passport Number',
        'Passport Expiry',
        'Cabin Class',
        'Included Bags',
        'Extra Bags',
        'Extra Bags Weight (kg)',
      ],
      ...passengers.map(({ booking, segment, p }) => [
        booking.bookingReference,
        p.ticketNumber,
        p.lastName,
        p.firstName,
        p.type,
        p.dateOfBirth.toISOString().slice(0, 10),
        p.nationality,
        p.passportNumber,
        p.passportExpiry?.toISOString().slice(0, 10),
        segment?.cabinClass,
        p.type === PassengerType.INFANT ? 0 : segment?.baggage.includedBags,
        p.extraBags,
        p.extraBagsWeightKg ?? '',
      ]),
    ]);

    const day = localDate(flight.departureTime, flight.origin.timeZone);
    const safeNumber = flight.flightNumber.replace(/[^A-Za-z0-9-]/g, '');
    return {
      filename: `passengers-${safeNumber}-${day}.csv`,
      csv,
      count: passengers.length,
    };
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  private requireCatalog(): FlightCatalogPort {
    if (!this.catalog) {
      throw new ServiceUnavailableException(
        'Flight data is not available yet (the flights module is not connected).',
      );
    }
    return this.catalog;
  }

  /** The flight, if it belongs to the moderator's airline (6.1). */
  private async ownedFlight(
    moderatorId: string,
    flightId: string,
  ): Promise<FlightForBooking> {
    const flight = await this.requireCatalog().findFlightForBooking(flightId);
    if (!flight) throw new NotFoundException('Flight not found.');
    if (
      !flight.airline.moderatorId ||
      flight.airline.moderatorId !== moderatorId
    ) {
      throw new ForbiddenException(
        'You can only manage flights of the airline assigned to you.',
      );
    }
    return flight;
  }
}

function flightView(flight: FlightForBooking) {
  return {
    id: flight.id,
    airline: { id: flight.airline.id, name: flight.airline.name },
    flightNumber: flight.flightNumber,
    origin: flight.origin.iata,
    destination: flight.destination.iata,
    departureTime: flight.departureTime,
    departureLocal: localTime(flight.departureTime, flight.origin.timeZone),
    status: flight.status,
  };
}

/** One booking as the airline sees it: only what concerns this flight. */
function airlineBookingView(booking: StoredBooking, flightId: string) {
  const segment = booking.segments.find(
    (s) => s.flightId.toString() === flightId,
  );
  return {
    id: booking._id.toString(),
    bookingReference: booking.bookingReference ?? null,
    status: booking.status,
    cabinClass: segment?.cabinClass ?? null,
    passengerCounts: booking.passengerCounts,
    seats: booking.seats,
    passengers: booking.passengers.map((p) => ({
      type: p.type,
      firstName: p.firstName,
      lastName: p.lastName,
      ticketNumber: p.ticketNumber ?? null,
      extraBags: p.extraBags,
      extraBagsWeightKg: p.extraBagsWeightKg ?? null,
    })),
    amountForThisFlight: segment
      ? round2(segment.fareTotal + segment.baggageTotal)
      : 0,
    currency: booking.currency,
    holdExpiresAt:
      booking.status === FlightBookingStatus.PENDING_PAYMENT
        ? booking.holdExpiresAt
        : null,
    createdAt: booking.createdAt,
    confirmedAt: booking.confirmedAt ?? null,
    cancelledAt: booking.cancelledAt ?? null,
    cancelledBy: booking.cancelledBy ?? null,
  };
}
