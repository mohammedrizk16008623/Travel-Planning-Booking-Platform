import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';

import { ChangeLeg } from './dto/change-flight.dto';
import { SelectSeatsDto } from './dto/select-seats.dto';
import {
  FlightBookingStatus,
  PassengerType,
} from './flight-bookings.constants';
import { detailView, StoredBooking } from './flight-booking.view';
import {
  cabinKeys,
  FlightBookingsService,
  occupyingSeats,
} from './flight-bookings.service';
import { cabinLayout, CabinLayout, seatLabels } from './seat-map';
import {
  BookedSegment,
  FlightBooking,
  FlightBookingDocument,
  SeatAssignment,
} from './schemas/flight-booking.schema';

/**
 * FLT-28 (optional): seat selection. A traveller sees the seat map of one
 * flight of their booking and picks a seat for each seated passenger
 * (infants sit on a lap). Free of charge.
 *
 * - When: a Confirmed booking, or a held booking whose passenger details
 *   were submitted (FLT-19), before that flight departs.
 * - One seat per passenger per flight, and one passenger per seat on the
 *   flight. Picking runs under the same per-cabin lock as seat holds
 *   (FLT-22), so two bookings can never get the same seat.
 * - Seats are stored on the booked flight. Cancelling, an expired hold or a
 *   flight change (FLT-27) frees them with no extra step, because only
 *   bookings that occupy seats are counted.
 */
@Injectable()
export class SeatSelectionService {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookingModel: Model<FlightBookingDocument>,
    private readonly bookings: FlightBookingsService,
  ) {}

  /** The seat map of one flight of my booking. */
  async seatMap(userId: string, bookingId: string, leg: ChangeLeg) {
    const booking = await this.bookings.findOwned(userId, bookingId);
    const index = legIndex(booking, leg);
    const segment = booking.segments[index];
    const layout = await this.layoutOf(segment);
    const taken = await this.takenByOthers(segment, booking._id);
    const mine = new Map(
      (segment.seatAssignments ?? []).map((a) => [a.seat, a.passengerIndex]),
    );
    const blocked = whyNotSelectable(booking, segment, new Date());

    return {
      bookingId: booking._id.toString(),
      leg,
      flightNumber: segment.flightNumber,
      cabinClass: segment.cabinClass,
      departureTime: segment.departureTime,
      canSelect: blocked === null,
      reason: blocked?.message ?? null,
      seatLetters: layout.letters.join(''),
      seatsFree: layout.rows
        .flatMap((r) => r.seats)
        .filter((s) => !taken.has(s) && !mine.has(s)).length,
      rows: layout.rows.map(({ row, seats }) => ({
        row,
        seats: seats.map((seat) => ({
          seat,
          status: mine.has(seat) ? 'mine' : taken.has(seat) ? 'taken' : 'free',
          passengerIndex: mine.get(seat) ?? null,
        })),
      })),
      passengers: booking.passengers.map((p, i) => ({
        passengerIndex: i,
        name: `${p.firstName} ${p.lastName}`,
        type: p.type,
        seat:
          (segment.seatAssignments ?? []).find((a) => a.passengerIndex === i)
            ?.seat ?? null,
      })),
    };
  }

  /** Picks seats for some passengers on one flight of my booking. */
  async selectSeats(userId: string, bookingId: string, dto: SelectSeatsDto) {
    const booking = await this.bookings.findOwned(userId, bookingId);
    const index = legIndex(booking, dto.leg);
    const segment = booking.segments[index];
    const now = new Date();
    const blocked = whyNotSelectable(booking, segment, now);
    if (blocked) throw blocked;

    const layout = await this.layoutOf(segment);
    const assignments = this.merge(booking, segment, dto, seatLabels(layout));

    const updated = await this.bookings.withCabinLocks(
      cabinKeys({ segments: [segment] }),
      async (session) => {
        const taken = await this.takenByOthers(segment, booking._id, session);
        const clash = dto.seats.find((c) => taken.has(c.seat));
        if (clash) {
          throw new ConflictException(
            `Seat ${clash.seat} is already taken. Pick another seat.`,
          );
        }
        // Only while the booking is as read: same flight, still selectable.
        const stillThere = await this.bookingModel
          .updateOne(
            {
              _id: booking._id,
              ...(booking.status === FlightBookingStatus.CONFIRMED
                ? { status: FlightBookingStatus.CONFIRMED }
                : {
                    status: FlightBookingStatus.PENDING_PAYMENT,
                    holdExpiresAt: { $gt: now },
                  }),
              [`segments.${index}.flightId`]: segment.flightId,
              [`segments.${index}.cabinClass`]: segment.cabinClass,
            },
            { $set: { [`segments.${index}.seatAssignments`]: assignments } },
            { session },
          )
          .exec();
        if (stillThere.matchedCount !== 1) {
          throw new ConflictException(
            'The booking changed meanwhile (cancelled, expired or moved to another flight). Reload it and try again.',
          );
        }
        return this.bookingModel
          .findById(booking._id)
          .session(session)
          .lean()
          .exec();
      },
    );

    return {
      leg: dto.leg,
      flightNumber: segment.flightNumber,
      cabinClass: segment.cabinClass,
      seats: assignments.map((a) => {
        const p = booking.passengers[a.passengerIndex];
        return {
          passengerIndex: a.passengerIndex,
          name: `${p.firstName} ${p.lastName}`,
          seat: a.seat,
        };
      }),
      booking: detailView(updated as StoredBooking),
    };
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  /**
   * The passengers' seats after this request: the listed passengers get
   * their new seat, the others keep theirs. Checks the request itself.
   */
  private merge(
    booking: StoredBooking,
    segment: BookedSegment,
    dto: SelectSeatsDto,
    labels: Set<string>,
  ): SeatAssignment[] {
    const listed = new Set<number>();
    const picked = new Set<string>();
    for (const { passengerIndex, seat } of dto.seats) {
      const passenger = booking.passengers[passengerIndex];
      if (!passenger) {
        throw new BadRequestException(
          `There is no passenger ${passengerIndex} in this booking (it has ${booking.passengers.length}, counted from 0).`,
        );
      }
      if (passenger.type === PassengerType.INFANT) {
        throw new BadRequestException(
          `Passenger ${passengerIndex} is an infant and travels on an adult's lap, without a seat.`,
        );
      }
      if (listed.has(passengerIndex)) {
        throw new BadRequestException(
          `Passenger ${passengerIndex} is listed twice.`,
        );
      }
      if (picked.has(seat)) {
        throw new BadRequestException(`Seat ${seat} is listed twice.`);
      }
      if (!labels.has(seat)) {
        throw new BadRequestException(
          `Seat ${seat} does not exist in the ${segment.cabinClass} cabin of ${segment.flightNumber}.`,
        );
      }
      listed.add(passengerIndex);
      picked.add(seat);
    }

    const kept = (segment.seatAssignments ?? []).filter(
      (a) => !listed.has(a.passengerIndex),
    );
    const clash = kept.find((a) => picked.has(a.seat));
    if (clash) {
      throw new BadRequestException(
        `Seat ${clash.seat} is passenger ${clash.passengerIndex}'s seat. Move that passenger in the same request to swap.`,
      );
    }
    return [
      ...kept.map((a) => ({ passengerIndex: a.passengerIndex, seat: a.seat })),
      ...dto.seats.map((c) => ({
        passengerIndex: c.passengerIndex,
        seat: c.seat,
      })),
    ].sort((a, b) => a.passengerIndex - b.passengerIndex);
  }

  /** The cabin layout, from the flight's current capacity. */
  private async layoutOf(segment: BookedSegment): Promise<CabinLayout> {
    const flight = await this.bookings
      .requireCatalog()
      .findFlightForBooking(segment.flightId.toString());
    const cabin = flight?.cabins.find(
      (c) => c.cabinClass === segment.cabinClass,
    );
    if (!flight || !cabin) {
      throw new NotFoundException(
        `The ${segment.cabinClass} cabin of ${segment.flightNumber} no longer exists.`,
      );
    }
    return cabinLayout(segment.cabinClass, cabin.capacity);
  }

  /** Seats other bookings that still occupy seats have picked. */
  private async takenByOthers(
    segment: BookedSegment,
    bookingId: Types.ObjectId,
    session?: ClientSession,
  ): Promise<Set<string>> {
    const query = this.bookingModel
      .find({
        flightIds: segment.flightId,
        segments: {
          $elemMatch: {
            flightId: segment.flightId,
            cabinClass: segment.cabinClass,
          },
        },
        ...occupyingSeats(new Date()),
        _id: { $ne: bookingId },
      })
      .select('segments');
    if (session) query.session(session);
    const rows = await query.lean().exec();

    const taken = new Set<string>();
    for (const row of rows) {
      for (const s of row.segments) {
        if (
          s.flightId.toString() === segment.flightId.toString() &&
          s.cabinClass === segment.cabinClass
        ) {
          for (const a of s.seatAssignments ?? []) taken.add(a.seat);
        }
      }
    }
    return taken;
  }
}

function legIndex(booking: StoredBooking, leg: ChangeLeg): number {
  if (leg === ChangeLeg.RETURN) {
    if (booking.segments.length < 2) {
      throw new BadRequestException(
        'This is a one-way booking: it has no return flight.',
      );
    }
    return 1;
  }
  return 0;
}

/** Why seats cannot be picked on this flight now, or null if they can. */
function whyNotSelectable(
  booking: StoredBooking,
  segment: BookedSegment,
  now: Date,
): ConflictException | BadRequestException | null {
  if (booking.status === FlightBookingStatus.PENDING_PAYMENT) {
    if (!booking.holdExpiresAt || booking.holdExpiresAt <= now) {
      return new ConflictException('The seat hold expired.');
    }
    if (booking.passengers.length === 0) {
      return new BadRequestException(
        'Add the passenger details first (POST /api/flight-bookings).',
      );
    }
  } else if (booking.status !== FlightBookingStatus.CONFIRMED) {
    return new ConflictException(
      `This booking is ${booking.status}: seats can only be picked on a Confirmed or held booking.`,
    );
  }
  if (segment.departureTime <= now) {
    return new BadRequestException(
      `${segment.flightNumber} has already departed.`,
    );
  }
  return null;
}
