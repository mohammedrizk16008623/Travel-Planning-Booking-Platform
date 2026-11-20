
import {
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import {
  FlightBooking,
} from '../../flight-bookings/schemas/flight-booking.schema';
import {
  HotelBooking,
} from '../../hotel-bookings/schemas/hotel-booking.schema';
import { BookingType } from '../schemas/payment.schema';
import { toStripeMinorUnits } from '../stripe-booking-money';
import type { RefundRequest } from './booking-refunds.service';
import { HotelBookingStatus } from '../../hotel-bookings/hotel-bookings.constants';

@Injectable()
export class RefundAuthorizationService {
  constructor(
    @InjectModel(HotelBooking.name)
    private readonly hotels: Model<HotelBooking>,
    @InjectModel(FlightBooking.name)
    private readonly flights: Model<FlightBooking>,
  ) {}

  async assertAuthorized(
    bookingType: BookingType,
    input: RefundRequest,
    paymentCurrency: string,
    amountMinor: number,
  ): Promise<void> {
    if (
      !Types.ObjectId.isValid(input.bookingId) ||
      !Types.ObjectId.isValid(input.userId)
    ) {
      throw new ConflictException('Invalid booking or user');
    }

    const id = new Types.ObjectId(input.bookingId);
    const owner = new Types.ObjectId(input.userId);
    const reason = input.reason ?? 'cancellation';

    let authorizedAmount: number | undefined;
    let currency: string | undefined;

    if (bookingType === BookingType.HOTEL) {
      if (reason !== 'cancellation') {
        throw new ConflictException(
          'Unsupported hotel refund reason',
        );
      }

      const booking = await this.hotels.findOne({
  _id: id,
  userId: owner,
  status: HotelBookingStatus.CANCELLED,
}).exec();

      if (!booking) {
        throw new ConflictException(
          'No authorized hotel cancellation',
        );
      }

      authorizedAmount = booking.refundAmount;
      currency = booking.currency;
    } else if (bookingType === BookingType.FLIGHT) {
      const booking = await this.flights.findOne({
        _id: id,
        userId: owner,
      }).exec();

      if (!booking) {
        throw new ConflictException(
          'No authorized flight booking',
        );
      }

      currency = booking.currency;

      if (reason === 'cancellation') {
        if (booking.status !== 'Cancelled') {
          throw new ConflictException(
            'Flight is not cancelled',
          );
        }

        authorizedAmount = booking.refundAmount;
      } else {
        const match = /^change:(\d+)$/.exec(reason);

        if (!match) {
          throw new ConflictException(
            'Unsupported flight refund reason',
          );
        }

        const index = Number(match[1]);

        if (
          !Number.isSafeInteger(index) ||
          index < 0 ||
          index >= (booking.changes?.length ?? 0)
        ) {
          throw new ConflictException(
            'Unknown flight change',
          );
        }

        authorizedAmount =
          booking.changes[index].refundAmount;
      }
    }

    if (
      currency !== paymentCurrency ||
      authorizedAmount === undefined ||
      authorizedAmount <= 0
    ) {
      throw new ConflictException(
        'Refund is not authorized',
      );
    }

    const authorizedMinor = toStripeMinorUnits(
      authorizedAmount,
      currency,
    );

    if (authorizedMinor !== amountMinor) {
      throw new ConflictException(
        'Refund amount differs from the approved amount',
      );
    }
  }
}
