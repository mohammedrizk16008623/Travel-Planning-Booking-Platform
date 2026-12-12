import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';

import { HotelBooking } from '../../hotel-bookings/schemas/hotel-booking.schema';
import { FlightBooking } from '../../flight-bookings/schemas/flight-booking.schema';
import { BookingType } from '../schemas/payment.schema';
import { BookingRefund } from './booking-refund.schema';
import {
  baseReason,
  publicRefundStatus,
  refundPartsFilter,
} from './refund-parts';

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
    if (!Types.ObjectId.isValid(refundId) || !Types.ObjectId.isValid(userId)) {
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
      ownedBooking = await this.hotelBookings.findOne(bookingQuery).exec();
    } else if (refund.bookingType === BookingType.FLIGHT) {
      ownedBooking = await this.flightBookings.findOne(bookingQuery).exec();
    }

    // No information is disclosed about another user's refund.
    if (!ownedBooking) {
      throw new NotFoundException('Refund not found');
    }

    // FLT-27: one refund to the traveller, even when it went back to two
    // charges. Only flight bookings can have more than one.
    const parts =
      refund.bookingType === BookingType.FLIGHT
        ? await this.refunds.find(refundPartsFilter(refund)).exec()
        : [refund];

    return {
      id: refund._id.toString(),
      bookingType: refund.bookingType,
      bookingId: refund.bookingId,
      paymentId: refund.paymentId.toString(),
      reason: baseReason(refund.reason),
      amountMinor: parts.reduce((sum, part) => sum + part.amountMinor, 0),
      currency: refund.currency,
      status: publicRefundStatus(parts.map((part) => part.status)),
      stripeRefundId: refund.stripeRefundId ?? null,
      createdAt: refund.createdAt,
      updatedAt: refund.updatedAt,
    };
  }
}
