
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import {
  HotelBooking,
} from '../../hotel-bookings/schemas/hotel-booking.schema';
import {
  FlightBooking,
} from '../../flight-bookings/schemas/flight-booking.schema';
import { BookingType } from '../schemas/payment.schema';
import {
  BookingRefund,
  BookingRefundStatus,
} from './booking-refund.schema';

@Injectable()
export class RefundDetailsService {
  constructor(
    @InjectModel(BookingRefund.name)
    private readonly refunds: Model<BookingRefund>,

    @InjectModel(HotelBooking.name)
    private readonly hotelBookings: Model<HotelBooking>,

    @InjectModel(FlightBooking.name)
    private readonly flightBookings: Model<FlightBooking>,
  ) {}

  async getForUser(refundId: string, userId: string) {
    if (
      !Types.ObjectId.isValid(refundId) ||
      !Types.ObjectId.isValid(userId)
    ) {
      throw new NotFoundException('Refund not found');
    }

    const refund = await this.refunds.findById(refundId).exec();

    if (!refund) {
      throw new NotFoundException('Refund not found');
    }

    const bookingQuery = {
      _id: new Types.ObjectId(refund.bookingId),
      userId: new Types.ObjectId(userId),
    };

    let ownedBooking: unknown = null;

    if (refund.bookingType === BookingType.HOTEL) {
      ownedBooking = await this.hotelBookings
        .findOne(bookingQuery)
        .exec();
    } else if (refund.bookingType === BookingType.FLIGHT) {
      ownedBooking = await this.flightBookings
        .findOne(bookingQuery)
        .exec();
    }

    // No information is disclosed about another user's refund.
    if (!ownedBooking) {
      throw new NotFoundException('Refund not found');
    }

    const status =
      refund.status === BookingRefundStatus.SUCCEEDED
        ? 'Refunded'
        : refund.status === BookingRefundStatus.FAILED
          ? 'Failed'
          : 'Pending';

    return {
      id: refund._id.toString(),
      bookingType: refund.bookingType,
      bookingId: refund.bookingId,
      paymentId: refund.paymentId.toString(),
      reason: refund.reason,
      amountMinor: refund.amountMinor,
      currency: refund.currency,
      status,
      stripeRefundId: refund.stripeRefundId ?? null,
      createdAt: refund.createdAt,
      updatedAt: refund.updatedAt,
    };
  }
}
