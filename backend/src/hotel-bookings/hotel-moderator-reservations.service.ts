import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Hotel, HotelDocument } from '../hotels/schemas/hotel.schema';
import { toObjectId } from './date.util';
import { ListHotelReservationsQueryDto } from './dto/list-hotel-reservations-query.dto';
import { HotelBookingStatus, PAGE_SIZE } from './hotel-bookings.constants';
import { HotelBookingsService } from './hotel-bookings.service';
import {
  HotelBooking,
  HotelBookingDocument,
} from './schemas/hotel-booking.schema';

type PopulatedGuest = { _id: Types.ObjectId; name: string; email: string };

type GuestBooking = Omit<HotelBooking, 'userId'> & {
  _id: Types.ObjectId;
  userId: PopulatedGuest;
};

/** HTL-22: a hotel moderator views the reservations of their own hotel. */
@Injectable()
export class HotelModeratorReservationsService {
  constructor(
    @InjectModel(HotelBooking.name)
    private readonly bookingModel: Model<HotelBookingDocument>,
    @InjectModel(Hotel.name) private readonly hotelModel: Model<HotelDocument>,
    private readonly bookings: HotelBookingsService,
  ) {}

  /** GET /api/hotels/:id/reservations */
  async listForHotel(
    hotelId: string,
    moderatorId: string,
    query: ListHotelReservationsQueryDto,
  ) {
    const hotelObjectId = toObjectId(hotelId, 'hotel id');

    const hotel = await this.hotelModel.findById(hotelObjectId).lean();
    if (!hotel) throw new NotFoundException('Hotel not found.');

    // Section 6.1: a moderator may only manage the hotel they are assigned to.
    if (!hotel.moderatorId || hotel.moderatorId.toString() !== moderatorId) {
      throw new ForbiddenException(
        'You are only allowed to view reservations of your assigned hotel.',
      );
    }

    await this.bookings.expireStaleHolds();
    await this.bookings.markCompleted();

    const page = query.page ?? 1;
    // Expired holds were never real reservations, so they are hidden unless
    // the moderator asks for them explicitly.
    const filter = {
      hotelId: hotelObjectId,
      status: query.status ?? { $ne: HotelBookingStatus.EXPIRED },
    };

    const [rows, totalItems] = await Promise.all([
      this.bookingModel
        .find(filter)
        .sort({ checkInDate: -1, _id: -1 })
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .populate('userId', 'name email')
        .lean(),
      this.bookingModel.countDocuments(filter),
    ]);

    return {
      items: (rows as unknown as GuestBooking[]).map((b) => ({
        id: b._id.toString(),
        bookingReference: b.bookingReference ?? null,
        status: b.status,
        guest: {
          id: b.userId._id.toString(),
          name: b.userId.name,
          email: b.userId.email,
        },
        rooms: b.rooms.map((r) => ({
          roomId: r.roomId.toString(),
          roomNumber: r.roomNumber,
          roomType: r.roomType,
          adults: r.adults,
          children: r.childrenAges.length,
        })),
        checkInDate: b.checkInDate,
        checkOutDate: b.checkOutDate,
        nights: b.nights,
        totalPrice: b.totalPrice,
        currency: b.currency ?? null,
        holdExpiresAt:
          b.status === HotelBookingStatus.PENDING_PAYMENT
            ? b.holdExpiresAt
            : null,
      })),
      meta: {
        page,
        pageSize: PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / PAGE_SIZE),
      },
    };
  }
}
