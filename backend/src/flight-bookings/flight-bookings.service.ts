import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { ClientSession, Connection, Model, Types } from 'mongoose';

import { PLATFORM_CURRENCY } from '../itineraries/common/platform-currency';
import type { BookingPaymentTerms } from '../payments/interfaces/booking-payment.interface';
import {
  normalizeBookingCurrency,
  toStripeMinorUnits,
} from '../payments/stripe-booking-money';
import { FlightNotifier } from './flight-notifier';
import { CreateFlightHoldDto } from './dto/create-flight-hold.dto';
import {
  PassengerDetailsDto,
  SubmitFlightBookingDto,
} from './dto/submit-flight-booking.dto';
import {
  CabinClass,
  FlightBookingStatus,
  HOLD_MINUTES,
  MAX_PASSENGERS,
  PassengerType,
} from './flight-bookings.constants';
import {
  ageOn,
  generateBookingReference,
  generateTicketNumber,
  localDate,
  parseDateOnly,
  extraBagsOverweight,
  passengerTypeForAge,
  round2,
  toObjectId,
  seatsLeftMessage,
} from './flight-booking.rules';
import {
  detailView,
  flightConfirmationPath,
  StoredBooking,
} from './flight-booking.view';
import { FLIGHT_CATALOG_PORT } from './flight-catalog.port';
import type {
  FlightCatalogPort,
  FlightForBooking,
} from './flight-catalog.port';
import {
  BookedSegment,
  FlightBooking,
  FlightBookingDocument,
  Passenger,
} from './schemas/flight-booking.schema';

const SEAT_LOCKS_COLLECTION = 'flightbooking_seat_locks';

function isDuplicateKeyError(error: unknown): boolean {
  return (error as { code?: number } | null)?.code === 11000;
}

/**
 * A paid booking or change that can no longer get its seats (the flight was
 * cancelled, departed or lost seats meanwhile): the payments module must
 * refund the charge, so the 409 says so.
 */
export function refundOnConflict(error: unknown): never {
  if (error instanceof ConflictException) {
    throw new ConflictException(
      `${error.message} The payment must be refunded.`,
    );
  }
  throw error;
}

/** Lock / counter keys ("<flightId>:<cabinClass>") of a booking's flights. */
export function cabinKeys(booking: {
  segments: { flightId: Types.ObjectId; cabinClass: CabinClass }[];
}): string[] {
  return booking.segments.map(
    (s) => `${s.flightId.toString()}:${s.cabinClass}`,
  );
}

function splitCabinKey(key: string): [string, CabinClass] {
  const at = key.indexOf(':');
  return [key.slice(0, at), key.slice(at + 1) as CabinClass];
}

/** Filter for bookings that occupy seats right now: Confirmed or a live hold. */
export function occupyingSeats(now: Date) {
  return {
    $or: [
      { status: FlightBookingStatus.CONFIRMED },
      {
        status: FlightBookingStatus.PENDING_PAYMENT,
        holdExpiresAt: { $gt: now },
      },
    ],
  };
}

/**
 * FLT-27: Confirmed bookings whose pending flight change still holds seats
 * on the new flight (until the fare difference is paid or the hold ends).
 */
function pendingChangeHolding(now: Date) {
  return {
    status: FlightBookingStatus.CONFIRMED,
    'pendingChange.expiresAt': { $gt: now },
  };
}

const TYPE_LABEL: Record<PassengerType, string> = {
  [PassengerType.ADULT]: 'adults',
  [PassengerType.CHILD]: 'children',
  [PassengerType.INFANT]: 'infants',
};

/**
 * FLT-22 (hold seats), FLT-19 + FLT-21 (passenger and baggage details),
 * confirmation after payment, seat counting and the GEN-11 lifecycle sweeps.
 */
@Injectable()
export class FlightBookingsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(FlightBookingsService.name);
  private sweepTimer?: NodeJS.Timeout;

  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookingModel: Model<FlightBookingDocument>,
    @InjectConnection() private readonly connection: Connection,
    private readonly notifications: FlightNotifier,
    @Optional()
    @Inject(FLIGHT_CATALOG_PORT)
    private readonly catalog?: FlightCatalogPort,
  ) {}

  // ==========================================================================
  // Lifecycle sweeps (GEN-11)
  // ==========================================================================

  onModuleInit() {
    // Besides the lazy checks done by every read, sweep once a minute.
    this.sweepTimer = setInterval(() => {
      void this.runSweeps();
    }, 60_000);
    this.sweepTimer.unref();
  }

  onModuleDestroy() {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
  }

  async runSweeps() {
    try {
      await this.syncLifecycle();
    } catch (error) {
      this.logger.warn(`Lifecycle sweep failed: ${String(error)}`);
    }
  }

  async syncLifecycle() {
    await this.expireStaleHolds();
    await this.markCompleted();
  }

  /** FLT-22: Pending Payment -> Expired once the hold has passed. */
  async expireStaleHolds(): Promise<number> {
    const stale = {
      status: FlightBookingStatus.PENDING_PAYMENT,
      holdExpiresAt: { $lte: new Date() },
    };
    await this.dropExpiredChangeHolds();
    const expiring = await this.bookingModel
      .find(stale)
      .select('segments.flightId segments.cabinClass')
      .lean()
      .exec();
    if (expiring.length === 0) return 0;
    const result = await this.bookingModel.updateMany(stale, {
      $set: { status: FlightBookingStatus.EXPIRED },
    });
    if (result.modifiedCount > 0) {
      await this.refreshSeatCounters(expiring.flatMap(cabinKeys));
    }
    return result.modifiedCount;
  }

  /**
   * FLT-27: a flight change whose fare difference was not paid in time is
   * dropped (the booking keeps its old flight) and the seats it held on the
   * new flight go back to that flight's counters.
   */
  private async dropExpiredChangeHolds(): Promise<void> {
    const stale = {
      pendingChange: { $ne: null },
      'pendingChange.expiresAt': { $lte: new Date() },
    };
    const expired = await this.bookingModel
      .find(stale)
      .select('pendingChange.segment.flightId pendingChange.segment.cabinClass')
      .lean()
      .exec();
    if (expired.length === 0) return;
    await this.bookingModel.updateMany(stale, {
      $set: { pendingChange: null },
    });
    await this.refreshSeatCounters(
      expired.flatMap((b) =>
        b.pendingChange
          ? cabinKeys({ segments: [b.pendingChange.segment] })
          : [],
      ),
    );
  }

  /** Confirmed -> Completed once the last flight has landed. */
  async markCompleted(): Promise<number> {
    const result = await this.bookingModel.updateMany(
      {
        status: FlightBookingStatus.CONFIRMED,
        arrivalTime: { $lt: new Date() },
      },
      { $set: { status: FlightBookingStatus.COMPLETED } },
    );
    return result.modifiedCount;
  }

  // ==========================================================================
  // Seats
  // ==========================================================================

  /**
   * Seats taken in one cabin of one flight: Confirmed bookings, unexpired
   * holds and unexpired flight-change holds (FLT-27); infants take no seat.
   * Flight search (FLT-11) should show `capacity - seatsTaken` as the seats
   * left. `excludeBookingId` leaves one booking out (a booking changing its
   * own flight).
   */
  async seatsTaken(
    flightId: string,
    cabinClass: CabinClass,
    session?: ClientSession,
    excludeBookingId?: Types.ObjectId,
  ): Promise<number> {
    const id = toObjectId(flightId, 'flight id');
    const now = new Date();
    const notExcluded = excludeBookingId
      ? { _id: { $ne: excludeBookingId } }
      : {};
    const booked = this.bookingModel
      .find({
        flightIds: id,
        segments: { $elemMatch: { flightId: id, cabinClass } },
        ...occupyingSeats(now),
        ...notExcluded,
      })
      .select('seats');
    const changing = this.bookingModel
      .find({
        ...pendingChangeHolding(now),
        'pendingChange.segment.flightId': id,
        'pendingChange.segment.cabinClass': cabinClass,
        ...notExcluded,
      })
      .select('seats');
    if (session) {
      booked.session(session);
      changing.session(session);
    }
    const rows = [
      ...(await booked.lean().exec()),
      ...(await changing.lean().exec()),
    ];
    return rows.reduce((sum, row) => sum + row.seats, 0);
  }

  /**
   * The same for many flights at once (for search result pages):
   * { [flightId]: { [cabinClass]: seatsTaken } }.
   */
  async seatsTakenByFlight(
    flightIds: string[],
  ): Promise<Record<string, Partial<Record<CabinClass, number>>>> {
    const ids = flightIds.map((id) => toObjectId(id, 'flight id'));
    const wanted = new Set(ids.map((id) => id.toString()));
    const rows = await this.bookingModel
      .find({ flightIds: { $in: ids }, ...occupyingSeats(new Date()) })
      .select('seats segments.flightId segments.cabinClass')
      .lean()
      .exec();

    const changing = await this.bookingModel
      .find({
        ...pendingChangeHolding(new Date()),
        'pendingChange.segment.flightId': { $in: ids },
      })
      .select(
        'seats pendingChange.segment.flightId pendingChange.segment.cabinClass',
      )
      .lean()
      .exec();

    const result: Record<string, Partial<Record<CabinClass, number>>> = {};
    for (const id of wanted) result[id] = {};
    const add = (
      segment: { flightId: Types.ObjectId; cabinClass: CabinClass },
      seats: number,
    ) => {
      const id = segment.flightId.toString();
      if (!wanted.has(id)) return;
      result[id][segment.cabinClass] =
        (result[id][segment.cabinClass] ?? 0) + seats;
    };
    for (const row of rows) {
      for (const segment of row.segments) add(segment, row.seats);
    }
    for (const row of changing) {
      if (row.pendingChange) add(row.pendingChange.segment, row.seats);
    }
    return result;
  }

  // ==========================================================================
  // FLT-22: hold seats
  // ==========================================================================

  /**
   * POST /api/flight-bookings/hold
   *
   * Holds seats on every requested flight together, as ONE Pending Payment
   * booking that expires after HOLD_MINUTES. If any flight lacks seats,
   * nothing is held. Runs in a transaction that first writes a lock document
   * per flight cabin (always in the same order), so two concurrent holds for
   * the same cabin conflict, one is retried, and the retry sees the other's
   * seats: the cabin can never be oversold.
   */
  async createHold(userId: string, dto: CreateFlightHoldDto) {
    const catalog = this.requireCatalog();
    const userObjectId = toObjectId(userId, 'user id');
    const { adults, children, infants } = dto.passengers;

    if (adults + children + infants > MAX_PASSENGERS) {
      throw new BadRequestException(
        `At most ${MAX_PASSENGERS} passengers per booking.`,
      );
    }
    if (infants > adults) {
      throw new BadRequestException(
        'Each infant must travel on the lap of a different adult.',
      );
    }
    const flightIds = dto.segments.map((s) => s.flightId);
    if (new Set(flightIds).size !== flightIds.length) {
      throw new BadRequestException('The same flight cannot be booked twice.');
    }

    const flights: FlightForBooking[] = [];
    for (const segment of dto.segments) {
      const flight = await catalog.findFlightForBooking(segment.flightId);
      if (!flight) {
        throw new NotFoundException(`Flight ${segment.flightId} not found.`);
      }
      flights.push(flight);
    }
    const now = new Date();
    const seats = adults + children;
    const segments = dto.segments.map((requested, index) =>
      this.snapshotSegment(flights[index], requested.cabinClass, now, {
        adults,
        children,
        infants,
      }),
    );
    this.assertRoute(segments);
    if (flights.some((flight) => flight.currency !== PLATFORM_CURRENCY)) {
      throw new BadRequestException(
        `Flight fares must use ${PLATFORM_CURRENCY}.`,
      );
    }

    const capacity = new Map(
      dto.segments.map((requested, index) => [
        requested.flightId,
        flights[index].cabins.find(
          (c) => c.cabinClass === requested.cabinClass,
        )!.capacity,
      ]),
    );
    const lockKeys = dto.segments
      .map((s) => `${s.flightId}:${s.cabinClass}`)
      .sort();

    await this.expireStaleHolds();
    await this.ensureLocks(lockKeys);

    const fareTotal = round2(segments.reduce((sum, s) => sum + s.fareTotal, 0));
    const booking = await this.connection.transaction(async (session) => {
      // 1. Lock every flight cabin, always in the same order.
      for (const key of lockKeys) {
        await this.locks().updateOne(
          { _id: key as unknown as Types.ObjectId },
          { $inc: { version: 1 } },
          { session },
        );
      }

      // 2. Enough seats left on every flight?
      for (const segment of segments) {
        const flightId = segment.flightId.toString();
        const taken = await this.seatsTaken(
          flightId,
          segment.cabinClass,
          session,
        );
        const left = Math.max(0, capacity.get(flightId)! - taken);
        if (left < seats) {
          throw new ConflictException(
            `${seatsLeftMessage(left, segment.cabinClass, segment.flightNumber)}; nothing was held.`,
          );
        }
      }

      // 3. One Pending Payment booking for all flights.
      const holdExpiresAt = new Date(Date.now() + HOLD_MINUTES * 60 * 1000);
      const [created] = await this.bookingModel.create(
        [
          {
            userId: userObjectId,
            segments,
            flightIds: segments.map((s) => s.flightId),
            passengerCounts: { adults, children, infants },
            seats,
            passengers: [],
            currency: PLATFORM_CURRENCY,
            fareTotal,
            baggageTotal: 0,
            totalPrice: fareTotal,
            departureTime: segments[0].departureTime,
            arrivalTime: segments[segments.length - 1].arrivalTime,
            status: FlightBookingStatus.PENDING_PAYMENT,
            holdExpiresAt,
          },
        ],
        { session },
      );

      // 4. The flight's own seat counters (flight search, cabin edits).
      await this.syncSeatCounters(lockKeys, session, holdExpiresAt);
      return created;
    });

    return detailView(booking.toObject());
  }

  // ==========================================================================
  // FLT-19 + FLT-21: passenger and baggage details, booking summary
  // ==========================================================================

  /**
   * POST /api/flight-bookings
   *
   * Adds the passengers (FLT-19) and their extra bags (FLT-21) to a held
   * booking, records that the airline policies were accepted, and returns
   * the booking summary with the final price to pay. Can be sent again to
   * correct the details while the hold is active.
   */
  async submitDetails(userId: string, dto: SubmitFlightBookingDto) {
    const booking = await this.findOwned(userId, dto.bookingId);
    this.assertHoldActive(booking);
    if (booking.paymentStartedAt) {
      throw new ConflictException(
        'Passenger details are locked once payment starts.',
      );
    }

    const passengers = this.validatePassengers(booking, dto.passengers);
    const totalExtraBags = passengers.reduce((sum, p) => sum + p.extraBags, 0);
    // New passengers: seats picked for the old list (FLT-28) no longer apply.
    const segments = booking.segments.map((segment) => ({
      ...segment,
      baggageTotal: round2(totalExtraBags * segment.baggage.extraBagPrice),
      seatAssignments: [],
    }));
    const baggageTotal = round2(
      segments.reduce((sum, s) => sum + s.baggageTotal, 0),
    );
    const now = new Date();

    // Atomic: only while the hold is still active.
    const updated = await this.bookingModel
      .findOneAndUpdate(
        {
          _id: booking._id,
          userId: booking.userId,
          status: FlightBookingStatus.PENDING_PAYMENT,
          holdExpiresAt: { $gt: now },
          paymentStartedAt: null,
        },
        {
          $set: {
            passengers,
            segments,
            baggageTotal,
            totalPrice: round2(booking.fareTotal + baggageTotal),
            detailsSubmittedAt: now,
            policiesAcceptedAt: now,
          },
        },
        { new: true },
      )
      .lean()
      .exec();
    if (!updated) {
      throw new ConflictException(
        'The seat hold expired or payment started while the details were being edited.',
      );
    }
    return detailView(updated);
  }

  // ==========================================================================
  // Payments (PAY-01, owned by the payments teammate): call these
  // ==========================================================================

  /**
   * What the payments module should charge for this booking. Throws if the
   * booking is not the user's, not awaiting payment, its hold expired, or
   * the passenger details / policy acceptance are missing.
   */
  async getPayable(userId: string, bookingId: string) {
    const booking = await this.findOwned(userId, bookingId);
    this.assertHoldActive(booking);
    await this.assertActiveAirlines(booking.segments);
    if (!booking.detailsSubmittedAt || !booking.policiesAcceptedAt) {
      throw new BadRequestException(
        'Submit the passenger details and accept the airline policies before paying.',
      );
    }
    return {
      bookingId: booking._id.toString(),
      amount: booking.totalPrice,
      currency: booking.currency,
      holdExpiresAt: booking.holdExpiresAt,
      description: `Flight booking ${booking.segments
        .map((s) => s.flightNumber)
        .join(' / ')}`,
    };
  }

  async assertActiveAirlines(segments: BookedSegment[]) {
    const ids = segments.map((leg) => leg.airlineId.toString());
    if (!(await this.requireCatalog().airlinesActive(ids))) {
      throw new ConflictException('An airline on this booking is inactive.');
    }
  }

  /**
   * Called by the payments module once Stripe confirms the payment. Sets the
   * booking to Confirmed, gives it a unique reference and one e-ticket number
   * per passenger (FLT-23), and notifies the user (GEN-01).
   *
   * Safe to call twice (webhook retries): a Confirmed booking is returned
   * unchanged. If the hold already expired it throws 409, and the payments
   * module must refund the charge.
   */
  async confirmPayment(
    bookingId: string,
    paymentId?: string,
    terms?: BookingPaymentTerms,
  ) {
    const _id = toObjectId(bookingId, 'booking id');

    for (let attempt = 0; attempt < 5; attempt++) {
      const booking = await this.bookingModel.findById(_id).lean().exec();
      if (!booking) throw new NotFoundException('Booking not found.');
      if (paymentId && booking.paymentId === paymentId && booking.confirmedAt) {
        return detailView(booking);
      }
      if (booking.status === FlightBookingStatus.CONFIRMED) {
        if (paymentId) {
          throw new ConflictException(
            'Booking was confirmed with another payment.',
          );
        }
        return detailView(booking);
      }
      if (!booking.detailsSubmittedAt) {
        throw new ConflictException(
          'The passenger details were never submitted for this booking.',
        );
      }
      if (
        terms &&
        (normalizeBookingCurrency(booking.currency) !== terms.currency ||
          toStripeMinorUnits(booking.totalPrice, booking.currency) !==
            terms.amountMinor)
      ) {
        throw new ConflictException(
          'The payment does not match the booking total.',
        );
      }

      const passengers = booking.passengers.map((p) => ({
        ...p,
        ticketNumber: generateTicketNumber(),
      }));
      try {
        const keys = cabinKeys(booking);
        const confirmed = await this.withCabinLocks(keys, async (session) => {
          const ids = booking.segments.map((leg) => leg.airlineId.toString());
          if (!(await this.requireCatalog().airlinesActive(ids, session))) {
            // A payment was already in flight. Release only the pending
            // hold and let the payment adapter refund the charge.
            const expired = await this.bookingModel.updateOne(
              { _id, status: FlightBookingStatus.PENDING_PAYMENT },
              {
                $set: {
                  status: FlightBookingStatus.EXPIRED,
                  holdExpiresAt: new Date(),
                },
              },
              { session },
            );
            if (expired.modifiedCount)
              await this.syncSeatCounters(keys, session);
            return null;
          }
          const updated = await this.bookingModel
            .findOneAndUpdate(
              {
                _id,
                status: FlightBookingStatus.PENDING_PAYMENT,
                holdExpiresAt: { $gt: new Date() },
                // Details not changed since we read them.
                detailsSubmittedAt: booking.detailsSubmittedAt,
                totalPrice: booking.totalPrice,
                currency: booking.currency,
              },
              {
                $set: {
                  status: FlightBookingStatus.CONFIRMED,
                  bookingReference: generateBookingReference(),
                  confirmedAt: new Date(),
                  passengers,
                  ...(paymentId ? { paymentId } : {}),
                },
              },
              { new: true, session },
            )
            .lean()
            .exec();
          if (updated) {
            await this.syncSeatCounters(keys, session, new Date()).catch(
              refundOnConflict,
            );
          }
          return updated;
        });

        if (confirmed) {
          await this.notifyConfirmed(confirmed);
          return detailView(confirmed);
        }
        const current = await this.bookingModel
          .findById(_id)
          .select('status detailsSubmittedAt')
          .lean()
          .exec();
        if (current?.status === FlightBookingStatus.CONFIRMED) continue;
        if (
          current?.status === FlightBookingStatus.PENDING_PAYMENT &&
          current.detailsSubmittedAt?.getTime() !==
            booking.detailsSubmittedAt.getTime()
        ) {
          continue; // details were re-submitted meanwhile: re-read
        }
        throw new ConflictException(
          'The booking is no longer awaiting payment (the hold expired or it was cancelled).',
        );
      } catch (error) {
        if (isDuplicateKeyError(error)) continue; // reference collision
        throw error;
      }
    }
    throw new ConflictException('Could not confirm the booking. Please retry.');
  }

  /**
   * Called by the payments module when a payment fails or is abandoned:
   * releases the seats at once instead of waiting for the hold to expire.
   * Returns false if the booking was not awaiting payment.
   */
  /**
   * FLT-22: the traveller goes back to pick other cabins before paying, so
   * the hold they leave gives its seats back at once instead of blocking
   * them (and the new hold) until it runs out. Once payment has started
   * the hold is the payment's, and it is kept.
   */
  async releaseMyHold(
    userId: string,
    bookingId: string,
  ): Promise<{ released: boolean }> {
    const booking = await this.findOwned(userId, bookingId);
    if (booking.status !== FlightBookingStatus.PENDING_PAYMENT) {
      return { released: false };
    }
    if (booking.paymentStartedAt) {
      throw new ConflictException(
        'Payment has started for this booking, so its seats stay held.',
      );
    }
    const released = await this.bookingModel
      .findOneAndUpdate(
        {
          _id: booking._id,
          userId: booking.userId,
          status: FlightBookingStatus.PENDING_PAYMENT,
          paymentStartedAt: null,
        },
        {
          $set: {
            status: FlightBookingStatus.EXPIRED,
            holdExpiresAt: new Date(),
          },
        },
      )
      .select('segments.flightId segments.cabinClass')
      .lean()
      .exec();
    if (!released) return { released: false };
    await this.refreshSeatCounters(cabinKeys(released));
    return { released: true };
  }

  async releaseHold(bookingId: string): Promise<boolean> {
    const released = await this.bookingModel
      .findOneAndUpdate(
        {
          _id: toObjectId(bookingId, 'booking id'),
          status: FlightBookingStatus.PENDING_PAYMENT,
        },
        {
          $set: {
            status: FlightBookingStatus.EXPIRED,
            holdExpiresAt: new Date(),
          },
        },
      )
      .select('segments.flightId segments.cabinClass')
      .lean()
      .exec();
    if (!released) return false;
    await this.refreshSeatCounters(cabinKeys(released));
    return true;
  }

  // ==========================================================================
  // The flight's own seat counters
  // ==========================================================================

  /**
   * Seats one cabin really uses, counted from the bookings: booked =
   * Confirmed or Completed, held = unexpired holds and unexpired flight-change
   * holds on this cabin (FLT-27). Infants take no seat.
   */
  async seatCounts(
    flightId: string,
    cabinClass: CabinClass,
    session?: ClientSession,
  ): Promise<{ bookedSeats: number; heldSeats: number }> {
    const id = toObjectId(flightId, 'flight id');
    const onCabin = {
      flightIds: id,
      segments: { $elemMatch: { flightId: id, cabinClass } },
    };
    const sum = async (filter: object) => {
      const query = this.bookingModel.find(filter).select('seats');
      if (session) query.session(session);
      const rows = await query.lean().exec();
      return rows.reduce((total, row) => total + row.seats, 0);
    };
    const now = new Date();
    const bookedSeats = await sum({
      ...onCabin,
      status: {
        $in: [FlightBookingStatus.CONFIRMED, FlightBookingStatus.COMPLETED],
      },
    });
    const heldSeats =
      (await sum({
        ...onCabin,
        status: FlightBookingStatus.PENDING_PAYMENT,
        holdExpiresAt: { $gt: now },
      })) +
      (await sum({
        ...pendingChangeHolding(now),
        'pendingChange.segment.flightId': id,
        'pendingChange.segment.cabinClass': cabinClass,
      }));
    return { bookedSeats, heldSeats };
  }

  /**
   * Copies the counts of the given cabins ("<flightId>:<cabinClass>") into
   * the flight documents, inside a transaction that holds their cabin locks.
   */
  async syncSeatCounters(
    keys: string[],
    session: ClientSession,
    mustDepartAfter?: Date,
  ) {
    const catalog = this.catalog;
    if (!catalog?.syncSeatCounters) return;
    for (const key of [...new Set(keys)].sort()) {
      const [flightId, cabinClass] = splitCabinKey(key);
      const counts = await this.seatCounts(flightId, cabinClass, session);
      await catalog.syncSeatCounters(
        flightId,
        cabinClass,
        counts,
        session,
        mustDepartAfter,
      );
    }
  }

  /**
   * After seats were released or moved from held to booked: refreshes the
   * counters under the cabin locks. Never throws (the booking change is
   * already saved; the next change or sweep corrects the counters).
   */
  async refreshSeatCounters(keys: string[]): Promise<void> {
    if (!this.catalog?.syncSeatCounters || keys.length === 0) return;
    try {
      await this.withCabinLocks(keys, (session) =>
        this.syncSeatCounters(keys, session),
      );
    } catch (error) {
      this.logger.warn(`Could not update seat counters: ${String(error)}`);
    }
  }

  // ==========================================================================
  // Shared helpers
  // ==========================================================================

  /** The user's own booking, or 404 (also for someone else's booking). */
  async findOwned(userId: string, bookingId: string): Promise<StoredBooking> {
    const booking = await this.bookingModel
      .findOne({
        _id: toObjectId(bookingId, 'booking id'),
        userId: toObjectId(userId, 'user id'),
      })
      .lean()
      .exec();
    if (!booking) throw new NotFoundException('Booking not found.');
    return booking;
  }

  /**
   * Runs `work` in a transaction that first locks the given flight cabins
   * ("<flightId>:<cabinClass>", locked in sorted order), exactly like a
   * FLT-22 hold. Used by flight changes (FLT-27).
   */
  async withCabinLocks<T>(
    keys: string[],
    work: (session: ClientSession) => Promise<T>,
  ): Promise<T> {
    const sorted = [...new Set(keys)].sort();
    await this.ensureLocks(sorted);
    return this.connection.transaction(async (session) => {
      for (const key of sorted) {
        await this.locks().updateOne(
          { _id: key as unknown as Types.ObjectId },
          { $inc: { version: 1 } },
          { session },
        );
      }
      return work(session);
    });
  }

  /** 503 until the flights module provides the catalog. */
  requireCatalog(): FlightCatalogPort {
    if (!this.catalog) {
      throw new ServiceUnavailableException(
        'Flight data is not available yet (the flights module is not connected).',
      );
    }
    return this.catalog;
  }

  private assertHoldActive(booking: StoredBooking) {
    if (booking.status !== FlightBookingStatus.PENDING_PAYMENT) {
      throw new ConflictException(
        `This booking is ${booking.status}, not awaiting payment.`,
      );
    }
    if (!booking.holdExpiresAt || booking.holdExpiresAt <= new Date()) {
      throw new ConflictException(
        'The seat hold has expired. Please search and hold the flight again.',
      );
    }
  }

  /** Copies what the booking needs from the flight and checks the cabin. */
  snapshotSegment(
    flight: FlightForBooking,
    cabinClass: CabinClass,
    now: Date,
    counts: { adults: number; children: number; infants: number },
  ): BookedSegment {
    if (!flight.bookable) {
      throw new ConflictException(
        // A Scheduled flight is unbookable only when its airline is inactive.
        flight.status === 'Scheduled'
          ? `${flight.airline.name} is not taking bookings right now.`
          : `Flight ${flight.flightNumber} is ${flight.status} and can no longer be booked.`,
      );
    }
    // The hold must end before departure.
    if (
      flight.departureTime.getTime() <=
      now.getTime() + HOLD_MINUTES * 60 * 1000
    ) {
      throw new BadRequestException(
        `Flight ${flight.flightNumber} departs too soon to be booked.`,
      );
    }
    const cabin = flight.cabins.find((c) => c.cabinClass === cabinClass);
    if (!cabin) {
      throw new BadRequestException(
        `Flight ${flight.flightNumber} has no ${cabinClass} cabin.`,
      );
    }
    return {
      flightId: toObjectId(flight.id, 'flight id'),
      airlineId: toObjectId(flight.airline.id, 'airline id'),
      airlineName: flight.airline.name,
      flightNumber: flight.flightNumber,
      origin: flight.origin,
      destination: flight.destination,
      departureTime: flight.departureTime,
      arrivalTime: flight.arrivalTime,
      cabinClass,
      fares: { ...cabin.fares },
      baggage: { ...cabin.baggage },
      cancellationTiers: flight.cancellationTiers.map((t) => ({ ...t })),
      fareTotal: round2(
        counts.adults * cabin.fares.adult +
          counts.children * cabin.fares.child +
          counts.infants * cabin.fares.infant,
      ),
      baggageTotal: 0,
    };
  }

  /** A round trip goes back the same way, after the outbound flight lands. */
  assertRoute(segments: BookedSegment[]) {
    if (segments.length < 2) return;
    const [outbound, inbound] = segments;
    if (
      inbound.origin.iata !== outbound.destination.iata ||
      inbound.destination.iata !== outbound.origin.iata
    ) {
      throw new BadRequestException(
        `The return flight must fly ${outbound.destination.iata} - ${outbound.origin.iata}.`,
      );
    }
    if (inbound.departureTime <= outbound.arrivalTime) {
      throw new BadRequestException(
        'The return flight must depart after the outbound flight lands.',
      );
    }
  }

  /** FLT-19 rules for the passengers of one booking. */
  private validatePassengers(
    booking: StoredBooking,
    input: PassengerDetailsDto[],
  ): Passenger[] {
    // Exactly the counts that were held.
    const held = booking.passengerCounts;
    const given = {
      [PassengerType.ADULT]: 0,
      [PassengerType.CHILD]: 0,
      [PassengerType.INFANT]: 0,
    };
    input.forEach((p) => (given[p.type] += 1));
    const expected = {
      [PassengerType.ADULT]: held.adults,
      [PassengerType.CHILD]: held.children,
      [PassengerType.INFANT]: held.infants,
    };
    const wrong = (Object.keys(expected) as PassengerType[]).filter(
      (type) => given[type] !== expected[type],
    );
    if (wrong.length > 0) {
      throw new BadRequestException(
        `The hold is for ${held.adults} adult(s), ${held.children} child(ren) and ${held.infants} infant(s); got ${wrong
          .map((type) => `${given[type]} ${TYPE_LABEL[type]}`)
          .join(', ')}.`,
      );
    }

    const international = booking.segments.some(
      (s) => s.origin.countryCode !== s.destination.countryCode,
    );
    const lastArrival = booking.segments[booking.segments.length - 1];
    const lastArrivalDate = localDate(
      lastArrival.arrivalTime,
      lastArrival.destination.timeZone,
    );
    const seen = new Set<string>();

    return input.map((p, index) => {
      const label = `Passenger ${index + 1} (${p.firstName} ${p.lastName})`;
      const dateOfBirth = parseDateOnly(p.dateOfBirth, `${label}: dateOfBirth`);
      if (dateOfBirth > new Date()) {
        throw new BadRequestException(
          `${label}: dateOfBirth is in the future.`,
        );
      }

      // The declared type must match the age on every day of travel.
      for (const segment of booking.segments) {
        const travelDate = localDate(
          segment.departureTime,
          segment.origin.timeZone,
        );
        const age = ageOn(p.dateOfBirth, travelDate);
        const actual = passengerTypeForAge(age);
        if (actual !== p.type) {
          throw new BadRequestException(
            `${label} is ${age} on ${travelDate} (flight ${segment.flightNumber}), so must travel as ${actual}, not ${p.type}.`,
          );
        }
      }

      const key = `${p.firstName}|${p.lastName}|${p.dateOfBirth}`.toLowerCase();
      if (seen.has(key)) {
        throw new BadRequestException(`${label} is listed twice.`);
      }
      seen.add(key);

      // FLT-19: every passenger gives a passport or ID number. Crossing a
      // border needs a passport, valid until the end of the trip; an ID on a
      // domestic trip may have no expiry date.
      if (!p.passportNumber) {
        throw new BadRequestException(
          `${label}: a ${international ? 'passport number' : 'passport or ID number'} is required.`,
        );
      }
      if (international && !p.passportExpiry) {
        throw new BadRequestException(
          `${label}: passportExpiry is required for an international trip.`,
        );
      }
      let passportExpiry: Date | undefined;
      if (p.passportExpiry) {
        passportExpiry = parseDateOnly(
          p.passportExpiry,
          `${label}: passportExpiry`,
        );
        if (p.passportExpiry <= lastArrivalDate) {
          throw new BadRequestException(
            `${label}: the passport expires before the trip ends.`,
          );
        }
      }

      // FLT-21: extra bags (infants have no checked bags).
      if (p.type === PassengerType.INFANT && p.extraBags > 0) {
        throw new BadRequestException(`${label}: infants cannot add bags.`);
      }
      for (const segment of booking.segments) {
        if (p.extraBags > segment.baggage.maxExtraBags) {
          throw new BadRequestException(
            `${label}: at most ${segment.baggage.maxExtraBags} extra bag(s) on flight ${segment.flightNumber}.`,
          );
        }
      }
      // FLT-19: the extra bags' weight, within the airline's kg per bag.
      const weight = p.extraBagsWeightKg ?? 0;
      if (weight > 0 && p.extraBags === 0) {
        throw new BadRequestException(
          `${label}: add an extra bag before giving its weight.`,
        );
      }
      const overweight = extraBagsOverweight(
        p.extraBags,
        weight,
        booking.segments,
      );
      if (overweight) {
        throw new BadRequestException(`${label}: ${overweight}`);
      }

      return {
        type: p.type,
        firstName: p.firstName,
        lastName: p.lastName,
        dateOfBirth,
        nationality: p.nationality,
        ...(p.passportNumber
          ? { passportNumber: p.passportNumber, passportExpiry }
          : {}),
        extraBags: p.extraBags,
        ...(weight > 0 ? { extraBagsWeightKg: weight } : {}),
      };
    });
  }

  private async notifyConfirmed(booking: StoredBooking) {
    const bookingId = booking._id.toString();
    const flights = booking.segments
      .map(
        (segment) =>
          `${segment.origin.iata} to ${segment.destination.iata} (${segment.flightNumber})`,
      )
      .join(', ');
    await this.notifications.notify(
      booking.userId.toString(),
      {
        type: 'flight_booking_confirmed',
        title: 'Flight booking confirmed',
        message: `Your booking ${booking.bookingReference} is confirmed for ${flights}. Your e-ticket is ready.`,
        data: {
          bookingId,
          bookingReference: booking.bookingReference,
          confirmationPath: flightConfirmationPath(bookingId),
        },
      },
      `flight_booking_confirmed:${bookingId}`,
    );
  }

  private locks() {
    return this.connection.collection(SEAT_LOCKS_COLLECTION);
  }

  /** One lock document per flight cabin, created outside the transaction. */
  private async ensureLocks(keys: string[]) {
    for (const key of keys) {
      try {
        await this.locks().updateOne(
          { _id: key as unknown as Types.ObjectId },
          { $setOnInsert: { version: 0 } },
          { upsert: true },
        );
      } catch (error) {
        // Two first-time requests may race to create it; either is fine.
        if (!isDuplicateKeyError(error)) throw error;
      }
    }
  }
}
