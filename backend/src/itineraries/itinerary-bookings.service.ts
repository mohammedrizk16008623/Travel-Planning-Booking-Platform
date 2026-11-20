import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types } from 'mongoose';

import { HotelReservationsService } from '../hotel-bookings/hotel-reservations.service';
import { AuthenticatedUser } from './auth/authenticated-user';
import { toBookingLinkView } from './booking-link-view';
import { PLATFORM_CURRENCY } from './common/platform-currency';
import { LinkBookingDto } from './dto/link-booking.dto';
import { FLIGHT_BOOKINGS_PORT } from './flight-bookings.port';
import type { ItineraryFlightBookingsPort } from './flight-bookings.port';
import { ItinerariesService } from './itineraries.service';
import {
  BookingType,
  ItineraryBooking,
  ItineraryBookingDocument,
} from './schemas/itinerary-booking.schema';

/**
 * GEN-11: only a paid booking can be linked: Confirmed, or Completed after
 * the stay/flight. Pending Payment, Expired and Cancelled cannot.
 */
export const LINKABLE_STATUSES = ['Confirmed', 'Completed'];

/** What ITN-27 needs from either kind of booking. */
interface FoundBooking {
  status: string;
  amount: number;
  bookingReference: string | null;
  label: string;
}

/**
 * ITN-27: link my booked flights and hotels to my itinerary days, feeding
 * the budget. Bookings are READ through their owners' code:
 *   hotel  -> HotelReservationsService.getMine (HTL-20), which only returns
 *             the user's own reservation (404 otherwise)
 *   flight -> FLIGHT_BOOKINGS_PORT, provided later by the flight bookings
 *             module (FLT-19/FLT-23); until then flight links answer 503
 * Nothing about bookings or payments is re-implemented here.
 */
@Injectable()
export class ItineraryBookingsService {
  constructor(
    @InjectModel(ItineraryBooking.name)
    private readonly bookingLinkModel: Model<ItineraryBooking>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly itinerariesService: ItinerariesService,
    private readonly hotelReservations: HotelReservationsService,
    @Optional()
    @Inject(FLIGHT_BOOKINGS_PORT)
    private readonly flightBookings?: ItineraryFlightBookingsPort,
  ) {}

  async link(
    user: AuthenticatedUser,
    itineraryId: string,
    dto: LinkBookingDto,
  ) {
    // 1. My itinerary, and a day of it (404 otherwise).
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    if (!itinerary.days.id(dto.dayId)) {
      throw new NotFoundException('Day not found in this itinerary');
    }

    // 2. My booking (404 if missing or someone else's), and paid.
    const booking = await this.findMyBooking(user, dto.type, dto.bookingId);
    if (!LINKABLE_STATUSES.includes(booking.status)) {
      throw new ConflictException(
        `Only confirmed bookings can be linked (this one is ${booking.status})`,
      );
    }

    // 3. Save the link; the day is re-checked inside the same transaction
    // so a day deleted at the same moment cannot leave an orphan link.
    let created: ItineraryBookingDocument | undefined;
    try {
      await this.connection.transaction(async (session) => {
        await this.itinerariesService.lockDayForWrite(
          itinerary,
          dto.dayId,
          session,
        );
        [created] = await this.bookingLinkModel.create(
          [
            {
              ownerId: itinerary.ownerId,
              itineraryId: itinerary._id,
              dayId: new Types.ObjectId(dto.dayId),
              type: dto.type,
              bookingId: new Types.ObjectId(dto.bookingId),
              bookingReference: booking.bookingReference,
              label: booking.label,
              amount: booking.amount,
              currency: PLATFORM_CURRENCY,
            },
          ],
          { session },
        );
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        throw new ConflictException(
          'This booking is already linked to this itinerary',
        );
      }
      throw error;
    }

    return toBookingLinkView(created!);
  }

  /**
   * ITN-27 "feeding the budget": the itinerary's linked bookings with their
   * CURRENT status, read again from their owners' code, so a booking
   * cancelled after it was linked stops counting. A booking that can no
   * longer be read is 'Unavailable' (and does not count).
   */
  async bookingsForBudget(userId: string, itineraryId: Types.ObjectId) {
    const links = await this.bookingLinkModel
      .find({ itineraryId })
      .sort({ createdAt: 1 })
      .lean()
      .exec();
    const user = { userId } as AuthenticatedUser;
    return Promise.all(
      links.map(async (link) => {
        let status: string;
        try {
          status = (
            await this.findMyBooking(user, link.type, link.bookingId.toString())
          ).status;
        } catch {
          status = 'Unavailable';
        }
        return {
          ...toBookingLinkView(link),
          status,
          counted: LINKABLE_STATUSES.includes(status),
        };
      }),
    );
  }

  private async findMyBooking(
    user: AuthenticatedUser,
    type: BookingType,
    bookingId: string,
  ): Promise<FoundBooking> {
    if (type === 'hotel') {
      // Throws 404 "Reservation not found." if it isn't mine.
      const reservation = await this.hotelReservations.getMine(
        user.userId,
        bookingId,
      );
      return {
        status: reservation.status,
        amount: reservation.totalPrice,
        bookingReference: reservation.bookingReference,
        label: `${reservation.hotel.name}, ${formatStay(
          reservation.checkInDate,
          reservation.checkOutDate,
        )}`,
      };
    }

    if (!this.flightBookings) {
      throw new ServiceUnavailableException(
        'Flight bookings are not available yet (FLT-19)',
      );
    }
    const flight = await this.flightBookings.findMine(user.userId, bookingId);
    if (!flight) {
      throw new NotFoundException('Flight booking not found');
    }
    return {
      status: flight.status,
      amount: flight.totalPrice,
      bookingReference: flight.bookingReference,
      label: flight.label,
    };
  }
}

/** "1 Mar - 4 Mar 2027" */
function formatStay(checkIn: Date, checkOut: Date): string {
  const day = (date: Date) =>
    new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'UTC',
    }).format(date);
  return `${day(checkIn)} - ${day(checkOut)} ${checkOut.getUTCFullYear()}`;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}
