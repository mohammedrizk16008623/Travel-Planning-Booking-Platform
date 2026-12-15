import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { Hotel, HotelDocument } from '../hotels/schemas/hotel.schema';
import { DAY_MS, round2, startOfTodayUTC, toObjectId } from './date.util';
import { ListHotelBookingsQueryDto } from './dto/list-hotel-bookings-query.dto';
import type { HotelBookingGroup } from './dto/list-hotel-bookings-query.dto';
import {
  HOTEL_NOTIFICATIONS_PORT,
  HOTEL_REFUND_PORT,
  HotelBookingStatus,
  PAGE_SIZE,
} from './hotel-bookings.constants';
import type { NotificationsPort, RefundPort } from './hotel-bookings.constants';
import { HotelBookingsService } from './hotel-bookings.service';
import {
  HotelBooking,
  HotelBookingDocument,
} from './schemas/hotel-booking.schema';
import { Review } from './schemas/review.schema';

/** Hotel fields we join onto a reservation. */
type PopulatedHotel = {
  _id: Types.ObjectId;
  name: string;
  address?: string;
  cityId: string;
  countryCode: string;
  policy?: { checkInTime?: string; checkOutTime?: string };
};

type PopulatedBooking = Omit<HotelBooking, 'hotelId'> & {
  _id: Types.ObjectId;
  hotelId: PopulatedHotel;
};

const GROUPS: Record<
  HotelBookingGroup,
  {
    status: HotelBookingStatus | { $in: HotelBookingStatus[] };
    sort: Record<string, 1 | -1>;
  }
> = {
  upcoming: { status: HotelBookingStatus.CONFIRMED, sort: { checkInDate: 1 } },
  // Not paid: rooms still held first, then holds that ran out
  pending: {
    status: {
      $in: [HotelBookingStatus.PENDING_PAYMENT, HotelBookingStatus.EXPIRED],
    },
    sort: { holdExpiresAt: -1 },
  },
  past: { status: HotelBookingStatus.COMPLETED, sort: { checkOutDate: -1 } },
  cancelled: {
    status: HotelBookingStatus.CANCELLED,
    sort: { cancelledAt: -1 },
  },
};

/**
 * HTL-20 (view my reservations) and HTL-21 (cancel a reservation).
 * Every method only ever touches the logged-in user's own reservations.
 */
@Injectable()
export class HotelReservationsService {
  private readonly logger = new Logger(HotelReservationsService.name);

  constructor(
    @InjectModel(HotelBooking.name)
    private readonly bookingModel: Model<HotelBookingDocument>,
    @InjectModel(Hotel.name) private readonly hotelModel: Model<HotelDocument>,
    @InjectModel(Review.name) private readonly reviewModel: Model<Review>,
    private readonly bookings: HotelBookingsService,
    @Optional()
    @Inject(HOTEL_REFUND_PORT)
    private readonly refunds?: RefundPort,
    @Optional()
    @Inject(HOTEL_NOTIFICATIONS_PORT)
    private readonly notifications?: NotificationsPort,
  ) {}

  // ==========================================================================
  // HTL-20: my reservations, grouped Upcoming / Past / Cancelled
  // ==========================================================================

  /** GET /api/hotel-bookings */
  async listMine(userId: string, query: ListHotelBookingsQueryDto) {
    const userObjectId = toObjectId(userId, 'user id');
    await this.syncLifecycle();

    const group = query.group ?? 'upcoming';
    const page = query.page ?? 1;
    const { status, sort } = GROUPS[group];

    const [rows, totalItems, upcoming, pending, past, cancelled] =
      await Promise.all([
        this.bookingModel
          .find({ userId: userObjectId, status })
          .sort(sort)
          .skip((page - 1) * PAGE_SIZE)
          .limit(PAGE_SIZE)
          .populate('hotelId', 'name cityId countryCode')
          .lean(),
        this.bookingModel.countDocuments({ userId: userObjectId, status }),
        this.countGroup(userObjectId, 'upcoming'),
        this.countGroup(userObjectId, 'pending'),
        this.countGroup(userObjectId, 'past'),
        this.countGroup(userObjectId, 'cancelled'),
      ]);

    return {
      group,
      items: (rows as unknown as PopulatedBooking[]).map((b) =>
        this.toSummary(b),
      ),
      counts: { upcoming, pending, past, cancelled },
      meta: {
        page,
        pageSize: PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / PAGE_SIZE),
      },
    };
  }

  /**
   * GET /api/hotel-bookings/:id. Includes my review of this stay, if any,
   * also when an admin hid it (GEN-10: hidden content stays visible to its
   * author), so the author can see, edit or delete it.
   */
  async getMine(userId: string, bookingId: string) {
    await this.syncLifecycle();
    const booking = await this.loadPopulated(userId, bookingId);
    const review = await this.reviewModel
      .findOne({ bookingId: booking._id })
      .lean();
    return {
      ...this.toDetail(booking),
      review: review
        ? {
            id: review._id.toString(),
            rating: review.rating,
            comment: review.comment ?? null,
            isHidden: review.isHidden,
            moderatorReply: review.moderatorReply ?? null,
            moderatorRepliedAt: review.moderatorRepliedAt ?? null,
            createdAt: review.createdAt,
            updatedAt: review.updatedAt,
          }
        : null,
    };
  }

  // ==========================================================================
  // HTL-21: cancel a Confirmed reservation as a whole
  // ==========================================================================

  /** GET /api/hotel-bookings/:id/cancellation-preview */
  async previewCancellation(userId: string, bookingId: string) {
    await this.syncLifecycle();
    const booking = await this.findOwned(userId, bookingId);
    this.assertCancellable(booking);
    const refund = await this.computeRefund(booking);
    return { bookingId: booking._id.toString(), ...refund };
  }

  /** POST /api/hotel-bookings/:id/cancel */
  async cancel(userId: string, bookingId: string) {
    await this.syncLifecycle();
    const booking = await this.findOwned(userId, bookingId);
    this.assertCancellable(booking);
    const refund = await this.computeRefund(booking);

    // Atomic status change: two parallel cancel calls cannot both succeed.
    // Rooms are released automatically, because only Confirmed reservations
    // and unexpired holds block a room.
    const cancelled = await this.bookingModel.findOneAndUpdate(
      {
        _id: booking._id,
        userId: booking.userId,
        status: HotelBookingStatus.CONFIRMED,
      },
      {
        $set: {
          status: HotelBookingStatus.CANCELLED,
          cancelledAt: new Date(),
          refundPercentage: refund.refundPercentage,
          refundAmount: refund.refundAmount,
          refundStatus: refund.refundAmount > 0 ? 'Pending' : 'None',
        },
      },
      { new: true },
    );
    if (!cancelled) {
      throw new ConflictException(
        'This reservation can no longer be cancelled.',
      );
    }

    if (refund.refundAmount > 0) {
      await this.requestRefund(cancelled, refund.refundAmount);
    }
    const updated = await this.loadPopulated(userId, bookingId);
    await this.notifyCancelled(updated);
    return this.toDetail(updated);
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  private async syncLifecycle() {
    await this.bookings.expireStaleHolds();
    await this.bookings.markCompleted();
  }

  private countGroup(userId: Types.ObjectId, group: HotelBookingGroup) {
    return this.bookingModel.countDocuments({
      userId,
      status: GROUPS[group].status,
    });
  }

  private async findOwned(
    userId: string,
    bookingId: string,
  ): Promise<HotelBookingDocument> {
    const booking = await this.bookingModel.findOne({
      _id: toObjectId(bookingId, 'reservation id'),
      userId: toObjectId(userId, 'user id'),
    });
    if (!booking) throw new NotFoundException('Reservation not found.');
    return booking;
  }

  private async loadPopulated(
    userId: string,
    bookingId: string,
  ): Promise<PopulatedBooking> {
    const row = await this.bookingModel
      .findOne({
        _id: toObjectId(bookingId, 'reservation id'),
        userId: toObjectId(userId, 'user id'),
      })
      .populate(
        'hotelId',
        'name address cityId countryCode policy.checkInTime policy.checkOutTime',
      )
      .lean();
    if (!row) throw new NotFoundException('Reservation not found.');
    return row as unknown as PopulatedBooking;
  }

  /** HTL-21: only a Confirmed reservation, and only before the check-in date. */
  private assertCancellable(booking: HotelBookingDocument) {
    if (booking.status !== HotelBookingStatus.CONFIRMED) {
      throw new BadRequestException(
        `Only Confirmed reservations can be cancelled (this one is ${booking.status}).`,
      );
    }
    if (booking.checkInDate <= startOfTodayUTC()) {
      throw new BadRequestException(
        'A reservation can only be cancelled before its check-in date.',
      );
    }
  }

  /**
   * Refund from the hotel's cancellation tiers (HTL-10), same rule as FLT-09:
   * use the tier with the highest threshold that does not exceed the days
   * remaining; if no tier applies the refund is 0%. The refund is computed on
   * the full total.
   */
  private async computeRefund(booking: HotelBookingDocument) {
    // HTL-21: the tiers the guest accepted, else (older bookings) today's
    const tiers =
      booking.acceptedCancellationTiers ??
      (await this.hotelModel.findById(booking.hotelId).lean())?.policy
        ?.cancellationTiers ??
      [];

    const daysBeforeCheckIn = Math.floor(
      (booking.checkInDate.getTime() - startOfTodayUTC().getTime()) / DAY_MS,
    );

    let applied: {
      daysBeforeCheckIn: number;
      refundPercentage: number;
    } | null = null;
    for (const tier of tiers) {
      if (
        tier.daysBeforeCheckIn <= daysBeforeCheckIn &&
        (!applied || tier.daysBeforeCheckIn > applied.daysBeforeCheckIn)
      ) {
        applied = tier;
      }
    }

    const refundPercentage = applied?.refundPercentage ?? 0;
    return {
      totalPrice: booking.totalPrice,
      currency: booking.currency ?? null,
      daysBeforeCheckIn,
      appliedTier: applied
        ? {
            daysBeforeCheckIn: applied.daysBeforeCheckIn,
            refundPercentage: applied.refundPercentage,
          }
        : null,
      refundPercentage,
      refundAmount: round2((booking.totalPrice * refundPercentage) / 100),
    };
  }

  /** PAY-03 hook: the payments code issues the actual Stripe refund. */
  private async requestRefund(booking: HotelBookingDocument, amount: number) {
    if (!this.refunds) return; // stays 'Pending' until payments is connected
    try {
      const result = await this.refunds.issueRefund({
        bookingId: booking._id.toString(),
        userId: booking.userId.toString(),
        amount,
      });
      await this.bookingModel.updateOne(
        { _id: booking._id, refundStatus: 'Pending' },
        {
          $set: {
            refundStatus: result.status,
            ...(result.refundId ? { refundId: result.refundId } : {}),
          },
        },
      );
    } catch (error) {
      // The cancellation already left the refund pending for reconciliation.
      this.logger.warn(
        `Refund request requires reconciliation: ${String(error)}`,
      );
    }
  }

  private async notifyCancelled(booking: PopulatedBooking) {
    try {
      const refund = booking.refundAmount ?? 0;
      const currency = booking.currency ? ` ${booking.currency}` : '';
      const refundMessage =
        refund > 0
          ? ` The refund amount is ${refund}${currency} and its status is ${booking.refundStatus.toLowerCase()}.`
          : ' No refund applies.';
      await this.notifications?.notify(booking.userId.toString(), {
        type: 'hotel_booking_cancelled',
        title: 'Hotel reservation cancelled',
        message: `Reservation ${booking.bookingReference} was cancelled.${refundMessage}`,
        data: {
          bookingId: booking._id.toString(),
          refundAmount: refund,
          refundStatus: booking.refundStatus,
          currency: booking.currency ?? null,
        },
      });
    } catch (error) {
      this.logger.warn(`Cancellation notification failed: ${String(error)}`);
    }
  }

  // ---- response shapes ------------------------------------------------------

  private guestTotals(booking: PopulatedBooking) {
    return {
      adults: booking.rooms.reduce((sum, r) => sum + r.adults, 0),
      children: booking.rooms.reduce(
        (sum, r) => sum + r.childrenAges.length,
        0,
      ),
    };
  }

  /** List row: reference, hotel, rooms, dates, guests, total, status. */
  private toSummary(booking: PopulatedBooking) {
    return {
      id: booking._id.toString(),
      bookingReference: booking.bookingReference ?? null,
      status: booking.status,
      hotel: {
        id: booking.hotelId._id.toString(),
        name: booking.hotelId.name,
        cityId: booking.hotelId.cityId,
        countryCode: booking.hotelId.countryCode,
      },
      rooms: booking.rooms.map((r) => ({
        roomId: r.roomId.toString(),
        roomNumber: r.roomNumber,
        roomType: r.roomType,
      })),
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
      nights: booking.nights,
      guests: this.guestTotals(booking),
      totalPrice: booking.totalPrice,
      currency: booking.currency ?? null,
    };
  }

  /** Full details of one reservation. */
  private toDetail(booking: PopulatedBooking) {
    const showRefund =
      booking.status === HotelBookingStatus.CANCELLED ||
      booking.refundStatus !== 'None';

    return {
      id: booking._id.toString(),
      bookingReference: booking.bookingReference ?? null,
      status: booking.status,
      hotel: {
        id: booking.hotelId._id.toString(),
        name: booking.hotelId.name,
        address: booking.hotelId.address,
        cityId: booking.hotelId.cityId,
        countryCode: booking.hotelId.countryCode,
        checkInTime: booking.hotelId.policy?.checkInTime,
        checkOutTime: booking.hotelId.policy?.checkOutTime,
      },
      rooms: booking.rooms.map((r) => ({
        roomId: r.roomId.toString(),
        roomNumber: r.roomNumber,
        roomType: r.roomType,
        adults: r.adults,
        childrenAges: r.childrenAges,
        pricePerNight: r.pricePerNight,
        subtotal: r.subtotal,
      })),
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
      nights: booking.nights,
      guests: this.guestTotals(booking),
      totalPrice: booking.totalPrice,
      currency: booking.currency ?? null,
      holdExpiresAt:
        booking.status === HotelBookingStatus.PENDING_PAYMENT
          ? booking.holdExpiresAt
          : null,
      confirmedAt: booking.confirmedAt ?? null,
      cancelledAt: booking.cancelledAt ?? null,
      refund: showRefund
        ? {
            percentage: booking.refundPercentage ?? 0,
            amount: booking.refundAmount ?? 0,
            status: booking.refundStatus,
            refundId: booking.refundId ?? null,
          }
        : null,
      canCancel:
        booking.status === HotelBookingStatus.CONFIRMED &&
        booking.checkInDate > startOfTodayUTC(),
      createdAt: booking.createdAt,
    };
  }
}
