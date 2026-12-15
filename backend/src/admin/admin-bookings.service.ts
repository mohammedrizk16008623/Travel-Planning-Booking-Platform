import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { LIST_PAGE_SIZE, parseListPage } from '../common/list-pagination';
import { localTime } from '../flight-bookings/flight-booking.rules';
import { FlightBooking } from '../flight-bookings/schemas/flight-booking.schema';
import { HotelBooking } from '../hotel-bookings/schemas/hotel-booking.schema';
import { FlightBookingStatus } from '../flight-bookings/flight-bookings.constants';
import { HotelBookingStatus } from '../hotel-bookings/hotel-bookings.constants';
import { AdminNamesService } from './admin-names.service';

type BookingType = 'flight' | 'hotel';

export interface BookingQuery {
  type?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
  page?: string;
  limit?: string;
}

export interface AdminBooking {
  id: string;
  type: BookingType;
  reference: string | null;
  userId: string;
  userName: string | null;
  userEmail: string | null;
  providerId: string | null;
  providerName: string | null;
  startDate: Date;
  endDate: Date;
  departureLocal?: ReturnType<typeof localTime> | null;
  arrivalLocal?: ReturnType<typeof localTime> | null;
  amount: number;
  currency: string | null;
  status: string;
  createdAt: Date;
}

@Injectable()
export class AdminBookingsService {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly flightModel: Model<FlightBooking>,
    @InjectModel(HotelBooking.name)
    private readonly hotelModel: Model<HotelBooking>,
    private readonly names: AdminNamesService,
  ) {}

  async listBookings(query: BookingQuery) {
    if (query.type && !['flight', 'hotel'].includes(query.type)) {
      throw new BadRequestException('Invalid booking type');
    }

    const page = parseListPage(query.page, query.limit);
    const limit = LIST_PAGE_SIZE;

    const parseDate = (value?: string): Date | undefined => {
      if (!value) return undefined;

      const date = new Date(value);

      if (Number.isNaN(date.getTime())) {
        throw new BadRequestException('Invalid date');
      }

      return date;
    };

    const startDate = parseDate(query.startDate);
    const endDate = parseDate(query.endDate);

    if (startDate && endDate && startDate > endDate) {
      throw new BadRequestException('Invalid date range');
    }

    const flightFilter: {
      status?: FlightBookingStatus;
      departureTime?: { $gte?: Date; $lte?: Date };
    } = {};

    const hotelFilter: {
      status?: HotelBookingStatus;
      checkInDate?: { $gte?: Date; $lte?: Date };
    } = {};

    if (query.status) {
      const flightStatuses = Object.values(FlightBookingStatus);
      const hotelStatuses = Object.values(HotelBookingStatus);

      if (flightStatuses.includes(query.status as FlightBookingStatus)) {
        flightFilter.status = query.status as FlightBookingStatus;
      }

      if (hotelStatuses.includes(query.status as HotelBookingStatus)) {
        hotelFilter.status = query.status as HotelBookingStatus;
      }
    }

    if (startDate || endDate) {
      flightFilter.departureTime = {};
      hotelFilter.checkInDate = {};

      if (startDate) {
        flightFilter.departureTime.$gte = startDate;
        hotelFilter.checkInDate.$gte = startDate;
      }

      if (endDate) {
        flightFilter.departureTime.$lte = endDate;
        hotelFilter.checkInDate.$lte = endDate;
      }
    }

    const bookings: Omit<AdminBooking, 'userName' | 'userEmail'>[] = [];

    if (
      (!query.type || query.type === 'flight') &&
      (!query.status ||
        Object.values(FlightBookingStatus).includes(
          query.status as FlightBookingStatus,
        ))
    ) {
      const flights = await this.flightModel.find(flightFilter).exec();

      bookings.push(
        ...flights.map((booking) => {
          const first = booking.segments[0];
          const last = booking.segments.at(-1);
          const departureZone = first?.origin?.timeZone;
          const arrivalZone = last?.destination?.timeZone;
          return {
            id: booking._id.toString(),
            type: 'flight' as const,
            reference: booking.bookingReference ?? null,
            userId: booking.userId.toString(),
            providerId: first?.airlineId.toString() ?? null,
            providerName: first?.airlineName ?? null,
            startDate: booking.departureTime,
            endDate: booking.arrivalTime,
            departureLocal: departureZone
              ? localTime(booking.departureTime, departureZone)
              : null,
            arrivalLocal: arrivalZone
              ? localTime(booking.arrivalTime, arrivalZone)
              : null,
            amount: booking.totalPrice,
            currency: booking.currency,
            status: booking.status,
            createdAt: booking.createdAt,
          };
        }),
      );
    }

    if (
      (!query.type || query.type === 'hotel') &&
      (!query.status ||
        Object.values(HotelBookingStatus).includes(
          query.status as HotelBookingStatus,
        ))
    ) {
      const hotels = await this.hotelModel.find(hotelFilter).exec();

      bookings.push(
        ...hotels.map((booking) => ({
          id: booking._id.toString(),
          type: 'hotel' as const,
          reference: booking.bookingReference ?? null,
          userId: booking.userId.toString(),
          providerId: booking.hotelId.toString(),
          providerName: null,
          startDate: booking.checkInDate,
          endDate: booking.checkOutDate,
          amount: booking.totalPrice,
          currency: booking.currency ?? null,
          status: booking.status,
          createdAt: booking.createdAt,
        })),
      );
    }

    bookings.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const total = bookings.length;
    const rows = bookings.slice((page - 1) * limit, page * limit);

    // ACC-17: each row names its traveller and provider, not only their ids.
    const [people, hotelNames] = await Promise.all([
      this.names.people(rows.map((row) => row.userId)),
      this.names.hotels(
        rows.flatMap((row) => (row.type === 'hotel' ? [row.providerId] : [])),
      ),
    ]);

    return {
      data: rows.map((row): AdminBooking => {
        const person = people.get(row.userId);
        return {
          ...row,
          userName: person?.name ?? null,
          userEmail: person?.email ?? null,
          providerName:
            row.providerName ?? hotelNames.get(row.providerId ?? '') ?? null,
        };
      }),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }
}
