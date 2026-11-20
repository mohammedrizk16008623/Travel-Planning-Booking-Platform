import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { FlightBooking } from '../../flight-bookings/schemas/flight-booking.schema';
import { HotelBooking } from '../../hotel-bookings/schemas/hotel-booking.schema';
import { NotificationsService } from '../../notifications/notifications.service';
import { BookingType } from '../schemas/payment.schema';
import { toStripeMinorUnits } from '../stripe-booking-money';

interface RefundBooking {
  userId: Types.ObjectId;
  bookingReference?: string;
}

interface RefundNotice {
  bookingType: BookingType;
  bookingId: string;
  amountMinor: number;
  currency: string;
  status: 'Refunded' | 'Failed';
  dedupeKey: string;
}

@Injectable()
export class RefundNotificationsService {
  constructor(
    @InjectModel(FlightBooking.name)
    private readonly flights: Model<RefundBooking>,
    @InjectModel(HotelBooking.name)
    private readonly hotels: Model<RefundBooking>,
    private readonly notifications: NotificationsService,
  ) {}

  async publish(notice: RefundNotice) {
    const { bookingType, bookingId, amountMinor, currency, status } = notice;
    if (!Types.ObjectId.isValid(bookingId)) return;
    const model =
      bookingType === BookingType.FLIGHT ? this.flights : this.hotels;
    const booking = await model
      .findById(bookingId)
      .select('userId bookingReference')
      .lean()
      .exec();
    if (!booking) return;

    const reference = booking.bookingReference ?? bookingId;
    const amount = `${amountMinor / toStripeMinorUnits(1, currency)} ${currency}`;
    await this.notifications.notify(
      booking.userId.toString(),
      {
        type: 'booking_refund',
        title: status === 'Refunded' ? 'Refund completed' : 'Refund failed',
        message:
          status === 'Refunded'
            ? `Your refund of ${amount} for booking ${reference} was completed.`
            : `Your refund of ${amount} for booking ${reference} failed. Please contact support.`,
        data: { bookingType, bookingId, amountMinor, currency, status },
      },
      { dedupeKey: `refund:${notice.dedupeKey}:${status}` },
    );
  }
}
