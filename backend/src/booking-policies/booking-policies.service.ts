import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { FlightBookingStatus } from '../flight-bookings/flight-bookings.constants';
import { FlightBooking } from '../flight-bookings/schemas/flight-booking.schema';
import { HotelBookingStatus } from '../hotel-bookings/hotel-bookings.constants';
import { HotelBooking } from '../hotel-bookings/schemas/hotel-booking.schema';
import { Hotel } from '../hotels/schemas/hotel.schema';
import {
  BookingPoliciesView,
  PolicyBookingType,
} from './dto/booking-policies.dto';

const NOT_ACCEPTABLE =
  'Policies can only be accepted while the booking awaits payment and its hold is active';

function validDate(value: unknown): value is Date {
  return value instanceof Date && !Number.isNaN(value.getTime());
}

/**
 * PAY-02: shows a booking's provider policies and records that the traveller
 * accepted them, with a timestamp. Payment (PAY-01) refuses a booking whose
 * policies were not accepted; for hotels the accepted version must also be the
 * hotel's current policy.
 */
@Injectable()
export class BookingPoliciesService {
  constructor(
    @InjectModel(HotelBooking.name)
    private readonly hotelBookings: Model<HotelBooking>,
    @InjectModel(Hotel.name) private readonly hotels: Model<Hotel>,
    @InjectModel(FlightBooking.name)
    private readonly flightBookings: Model<FlightBooking>,
  ) {}

  getPolicies(
    userId: string,
    type: PolicyBookingType,
    bookingId: string,
  ): Promise<BookingPoliciesView> {
    return type === 'hotel'
      ? this.hotelView(userId, bookingId)
      : this.flightView(userId, bookingId);
  }

  async acceptPolicies(
    userId: string,
    type: PolicyBookingType,
    bookingId: string,
    policyVersion?: string,
  ): Promise<BookingPoliciesView> {
    const now = new Date();

    if (type === 'flight') {
      await this.findFlightBooking(userId, bookingId);
      const result = await this.flightBookings.updateOne(
        {
          _id: new Types.ObjectId(bookingId),
          userId: new Types.ObjectId(userId),
          status: FlightBookingStatus.PENDING_PAYMENT,
          holdExpiresAt: { $gt: now },
          paymentStartedAt: null,
        },
        { $set: { policiesAcceptedAt: now } },
      );
      if (result.matchedCount === 0) {
        throw new ConflictException(NOT_ACCEPTABLE);
      }
      return this.flightView(userId, bookingId);
    }

    const booking = await this.findHotelBooking(userId, bookingId);
    const { version, tiers } = await this.currentHotelPolicyVersion(
      booking.hotelId,
    );
    if (
      policyVersion !== undefined &&
      policyVersion !== version.toISOString()
    ) {
      throw new ConflictException(
        'The hotel changed its policies; read them again before accepting',
      );
    }

    const result = await this.hotelBookings.updateOne(
      {
        _id: booking._id,
        userId: booking.userId,
        status: HotelBookingStatus.PENDING_PAYMENT,
        holdExpiresAt: { $gt: now },
        stripePaymentIntentId: { $exists: false },
      },
      {
        $set: {
          policiesAcceptedAt: now,
          acceptedPolicyUpdatedAt: version,
          // HTL-21: the refund tiers of the policy accepted here
          acceptedCancellationTiers: tiers,
        },
      },
    );
    if (result.matchedCount === 0) {
      throw new ConflictException(NOT_ACCEPTABLE);
    }
    return this.hotelView(userId, bookingId);
  }

  // --------------------------------------------------------------------------

  private async hotelView(
    userId: string,
    bookingId: string,
  ): Promise<BookingPoliciesView> {
    const booking = await this.findHotelBooking(userId, bookingId);
    const hotel = await this.hotels
      .findById(booking.hotelId)
      .select('policy')
      .lean()
      .exec();
    if (!hotel) throw new ConflictException('Booking hotel no longer exists');

    const policy = hotel.policy;
    const version = validDate(policy?.updatedAt) ? policy.updatedAt : null;
    const acceptedAt = validDate(booking.policiesAcceptedAt)
      ? booking.policiesAcceptedAt
      : null;
    const acceptedVersion = booking.acceptedPolicyUpdatedAt;

    return {
      bookingType: 'hotel',
      bookingId: booking._id.toString(),
      status: booking.status,
      holdExpiresAt: booking.holdExpiresAt ?? null,
      hotelPolicy: {
        checkInTime: policy?.checkInTime ?? '14:00',
        checkOutTime: policy?.checkOutTime ?? '11:00',
        cancellationTiers: (policy?.cancellationTiers ?? []).map((tier) => ({
          daysBeforeCheckIn: tier.daysBeforeCheckIn,
          refundPercentage: tier.refundPercentage,
        })),
      },
      policyVersion: version ? version.toISOString() : null,
      accepted:
        acceptedAt !== null &&
        version !== null &&
        validDate(acceptedVersion) &&
        acceptedVersion.getTime() === version.getTime(),
      acceptedAt,
      canAccept:
        version !== null &&
        this.holdActive(booking.status, booking.holdExpiresAt) &&
        !booking.stripePaymentIntentId,
    };
  }

  private async flightView(
    userId: string,
    bookingId: string,
  ): Promise<BookingPoliciesView> {
    const booking = await this.findFlightBooking(userId, bookingId);
    const acceptedAt = validDate(booking.policiesAcceptedAt)
      ? booking.policiesAcceptedAt
      : null;

    return {
      bookingType: 'flight',
      bookingId: booking._id.toString(),
      status: booking.status,
      holdExpiresAt: booking.holdExpiresAt ?? null,
      flightPolicies: booking.segments.map((segment) => ({
        flightNumber: segment.flightNumber,
        airlineName: segment.airlineName,
        baggage: {
          includedBags: segment.baggage.includedBags,
          maxKgPerBag: segment.baggage.maxKgPerBag,
          extraBagPrice: segment.baggage.extraBagPrice,
          maxExtraBags: segment.baggage.maxExtraBags,
        },
        cancellationTiers: (segment.cancellationTiers ?? []).map((tier) => ({
          hoursBeforeDeparture: tier.hoursBeforeDeparture,
          refundPercentage: tier.refundPercentage,
        })),
      })),
      policyVersion: null,
      accepted: acceptedAt !== null,
      acceptedAt,
      canAccept:
        this.holdActive(booking.status, booking.holdExpiresAt) &&
        !booking.paymentStartedAt,
    };
  }

  private holdActive(status: string, holdExpiresAt: Date | null) {
    return (
      status === 'Pending Payment' &&
      validDate(holdExpiresAt) &&
      holdExpiresAt.getTime() > Date.now()
    );
  }

  private async currentHotelPolicyVersion(hotelId: Types.ObjectId) {
    const hotel = await this.hotels
      .findById(hotelId)
      .select('policy.updatedAt policy.cancellationTiers')
      .lean()
      .exec();
    if (!hotel) throw new ConflictException('Booking hotel no longer exists');
    const version = hotel.policy?.updatedAt;
    if (!validDate(version)) {
      throw new ConflictException('The hotel has not published its policies');
    }
    const tiers = (hotel.policy?.cancellationTiers ?? []).map((t) => ({
      daysBeforeCheckIn: t.daysBeforeCheckIn,
      refundPercentage: t.refundPercentage,
    }));
    return { version, tiers };
  }

  private async findHotelBooking(userId: string, bookingId: string) {
    const booking = await this.hotelBookings
      .findOne({
        _id: new Types.ObjectId(bookingId),
        userId: new Types.ObjectId(userId),
      })
      .lean()
      .exec();
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }

  private async findFlightBooking(userId: string, bookingId: string) {
    const booking = await this.flightBookings
      .findOne({
        _id: new Types.ObjectId(bookingId),
        userId: new Types.ObjectId(userId),
      })
      .lean()
      .exec();
    if (!booking) throw new NotFoundException('Booking not found');
    return booking;
  }
}
