import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { FlightNotifier } from './flight-notifier';
import {
  BookingGroup,
  ListFlightBookingsQueryDto,
} from './dto/list-flight-bookings-query.dto';
import {
  FLIGHT_REFUND_PORT,
  FlightBookingStatus,
  PAGE_SIZE,
} from './flight-bookings.constants';
import type { RefundPort } from './flight-bookings.constants';
import { cabinKeys, FlightBookingsService } from './flight-bookings.service';
import {
  HOUR_MS,
  refundPercentageFor,
  round2,
  toObjectId,
} from './flight-booking.rules';
import {
  detailView,
  eTicketView,
  StoredBooking,
  summaryView,
} from './flight-booking.view';
import { FLIGHT_CATALOG_PORT } from './flight-catalog.port';
import type { FlightCatalogPort } from './flight-catalog.port';
import {
  FlightBooking,
  FlightBookingDocument,
} from './schemas/flight-booking.schema';

const GROUPS: Record<
  BookingGroup,
  { filter: () => Record<string, unknown>; sort: Record<string, 1 | -1> }
> = {
  upcoming: {
    filter: () => ({ status: FlightBookingStatus.CONFIRMED }),
    sort: { departureTime: 1, _id: 1 },
  },
  // Not paid: holds still open first, then the ones that ran out (Expired),
  // which no other group shows.
  pending: {
    filter: () => ({
      status: {
        $in: [FlightBookingStatus.PENDING_PAYMENT, FlightBookingStatus.EXPIRED],
      },
    }),
    sort: { holdExpiresAt: -1, _id: -1 },
  },
  past: {
    filter: () => ({ status: FlightBookingStatus.COMPLETED }),
    sort: { departureTime: -1, _id: -1 },
  },
  cancelled: {
    filter: () => ({ status: FlightBookingStatus.CANCELLED }),
    sort: { cancelledAt: -1, _id: -1 },
  },
};

/**
 * FLT-25 (my bookings), FLT-26 (cancel) and FLT-23 (e-ticket). Every method
 * only ever touches the logged-in user's own bookings.
 */
@Injectable()
export class MyFlightBookingsService {
  private readonly logger = new Logger(MyFlightBookingsService.name);

  constructor(
    @InjectModel(FlightBooking.name)
    private readonly bookingModel: Model<FlightBookingDocument>,
    private readonly bookings: FlightBookingsService,
    private readonly notifications: FlightNotifier,
    @Optional()
    @Inject(FLIGHT_REFUND_PORT)
    private readonly refunds?: RefundPort,
    @Optional()
    @Inject(FLIGHT_CATALOG_PORT)
    private readonly catalog?: FlightCatalogPort,
  ) {}

  // ==========================================================================
  // FLT-25
  // ==========================================================================

  /** GET /api/flight-bookings */
  async listMine(userId: string, query: ListFlightBookingsQueryDto) {
    const owner = toObjectId(userId, 'user id');
    await this.bookings.syncLifecycle();

    const group = query.group ?? 'upcoming';
    const page = query.page ?? 1;
    const { filter, sort } = GROUPS[group];
    const where = { userId: owner, ...filter() };

    const [rows, totalItems, counts] = await Promise.all([
      this.bookingModel
        .find(where)
        .sort(sort)
        .skip((page - 1) * PAGE_SIZE)
        .limit(PAGE_SIZE)
        .lean()
        .exec(),
      this.bookingModel.countDocuments(where).exec(),
      this.countGroups(userId),
    ]);

    return {
      group,
      items: (rows as StoredBooking[]).map(summaryView),
      counts,
      meta: {
        page,
        pageSize: PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / PAGE_SIZE),
      },
    };
  }

  /** GET /api/flight-bookings/:id */
  async getMine(userId: string, bookingId: string) {
    await this.bookings.syncLifecycle();
    return detailView(await this.bookings.findOwned(userId, bookingId));
  }

  // ==========================================================================
  // FLT-23
  // ==========================================================================

  async confirmation(userId: string, bookingId: string) {
    const booking = await this.bookings.findOwned(userId, bookingId);
    if (
      booking.status !== FlightBookingStatus.CONFIRMED &&
      booking.status !== FlightBookingStatus.COMPLETED
    ) {
      const expired =
        booking.status === FlightBookingStatus.PENDING_PAYMENT &&
        (!booking.holdExpiresAt || booking.holdExpiresAt <= new Date());
      return {
        status: expired ? FlightBookingStatus.EXPIRED : booking.status,
        ticket: null,
      };
    }

    // The original fare and allowances stay on the booking. Departure and
    // arrival come from the current schedule when the flight still exists.
    const catalog = this.catalog;
    const segments = catalog
      ? await Promise.all(
          booking.segments.map(async (segment) => {
            const flight = await catalog.findFlightForBooking(
              segment.flightId.toString(),
            );
            return flight
              ? {
                  ...segment,
                  departureTime: flight.departureTime,
                  arrivalTime: flight.arrivalTime,
                }
              : segment;
          }),
        )
      : booking.segments;
    return {
      status: booking.status,
      ticket: eTicketView({ ...booking, segments }),
    };
  }

  async eTicket(userId: string, bookingId: string) {
    const { status, ticket } = await this.confirmation(userId, bookingId);
    if (!ticket) {
      throw new ConflictException(
        `An e-ticket is only issued for a paid booking (this one is ${status}).`,
      );
    }
    return ticket;
  }

  // ==========================================================================
  // FLT-26
  // ==========================================================================

  /** GET /api/flight-bookings/:id/cancellation-preview */
  async previewCancellation(userId: string, bookingId: string) {
    await this.bookings.syncLifecycle();
    const booking = await this.bookings.findOwned(userId, bookingId);
    this.assertCancellable(booking);
    return {
      bookingId: booking._id.toString(),
      ...this.computeRefund(booking, new Date()),
    };
  }

  /** POST /api/flight-bookings/:id/cancel */
  async cancel(userId: string, bookingId: string) {
    await this.bookings.syncLifecycle();
    const booking = await this.bookings.findOwned(userId, bookingId);
    this.assertCancellable(booking);
    const now = new Date();
    const refund = this.computeRefund(booking, now);

    // Atomic: two parallel cancel calls cannot both succeed. The seats are
    // released by the status change, since only Confirmed bookings and live
    // holds take seats.
    const cancelled = await this.bookingModel
      .findOneAndUpdate(
        {
          _id: booking._id,
          userId: booking.userId,
          status: FlightBookingStatus.CONFIRMED,
          departureTime: { $gt: now },
        },
        {
          $set: {
            status: FlightBookingStatus.CANCELLED,
            cancelledAt: now,
            cancelledBy: 'user',
            refundPercentage: refund.refundPercentage,
            refundAmount: refund.refundAmount,
            refundStatus: refund.refundAmount > 0 ? 'Pending' : 'None',
          },
        },
        { new: true },
      )
      .lean()
      .exec();
    if (!cancelled) {
      throw new ConflictException('This booking can no longer be cancelled.');
    }
    await this.bookings.refreshSeatCounters(cabinKeys(cancelled));

    let result = cancelled as StoredBooking;
    if (refund.refundAmount > 0) {
      result = await this.requestRefund(result);
    }
    await this.notifications.notify(
      userId,
      {
        type: 'flight_booking_cancelled',
        title: 'Flight booking cancelled',
        message:
          refund.refundAmount > 0
            ? `Booking ${result.bookingReference} was cancelled. A refund of ${refund.refundAmount} ${result.currency} (${refund.refundPercentage}%) is ${result.refundStatus.toLowerCase()}.`
            : `Booking ${result.bookingReference} was cancelled. No refund applies under the airline's cancellation policy.`,
        data: {
          bookingId: result._id.toString(),
          bookingReference: result.bookingReference,
          refundAmount: refund.refundAmount,
        },
      },
      `flight_booking_cancelled:${result._id.toString()}`,
    );
    return detailView(result);
  }

  // ==========================================================================
  // Helpers
  // ==========================================================================

  private async countGroups(userId: string) {
    const owner = toObjectId(userId, 'user id');
    const entries = await Promise.all(
      (Object.keys(GROUPS) as BookingGroup[]).map(
        async (group) =>
          [
            group,
            await this.bookingModel
              .countDocuments({ userId: owner, ...GROUPS[group].filter() })
              .exec(),
          ] as const,
      ),
    );
    return Object.fromEntries(entries) as Record<BookingGroup, number>;
  }

  /** FLT-26: only a Confirmed booking, before its first flight departs. */
  private assertCancellable(booking: StoredBooking) {
    if (booking.status !== FlightBookingStatus.CONFIRMED) {
      throw new BadRequestException(
        `Only Confirmed bookings can be cancelled (this one is ${booking.status}).`,
      );
    }
    if (booking.departureTime <= new Date()) {
      throw new BadRequestException(
        'A booking can only be cancelled before its first flight departs.',
      );
    }
  }

  /** FLT-12 uses the outbound cancellation tier for the entire booking. */
  private computeRefund(booking: StoredBooking, now: Date) {
    const outbound = booking.segments[0];
    const refundPercentage = refundPercentageFor(
      outbound.cancellationTiers ?? [],
      (outbound.departureTime.getTime() - now.getTime()) / HOUR_MS,
    );
    const refundAmount = round2((booking.totalPrice * refundPercentage) / 100);
    let unallocatedRefund = refundAmount;
    const segments = booking.segments.map((segment, index) => {
      const hoursBeforeDeparture =
        (segment.departureTime.getTime() - now.getTime()) / HOUR_MS;
      const paid = round2(segment.fareTotal + segment.baggageTotal);
      const segmentRefund =
        index === booking.segments.length - 1
          ? unallocatedRefund
          : Math.min(
              unallocatedRefund,
              round2((paid * refundPercentage) / 100),
            );
      unallocatedRefund = round2(unallocatedRefund - segmentRefund);
      return {
        flightNumber: segment.flightNumber,
        hoursBeforeDeparture: Math.floor(hoursBeforeDeparture),
        paid,
        refundPercentage,
        refundAmount: segmentRefund,
      };
    });
    return {
      currency: booking.currency,
      totalPaid: booking.totalPrice,
      refundAmount,
      refundPercentage,
      segments,
    };
  }

  /**
   * PAY-03 (payments teammate) if connected; otherwise stays 'Pending'.
   * Also used for airline cancellations (FLT-06).
   */
  async requestRefund(booking: StoredBooking): Promise<StoredBooking> {
    if (!this.refunds) return booking;
    try {
      const result = await this.refunds.issueRefund({
        bookingId: booking._id.toString(),
        userId: booking.userId.toString(),
        amount: booking.refundAmount ?? 0,
      });
      const updated = await this.bookingModel
        .findOneAndUpdate(
          { _id: booking._id, refundStatus: 'Pending' },
          {
            $set: {
              refundStatus: result.status,
              ...(result.refundId ? { refundId: result.refundId } : {}),
            },
          },
          { new: true },
        )
        .lean()
        .exec();
      const latest =
        updated ??
        (await this.bookingModel.findById(booking._id).lean().exec());
      return (latest as StoredBooking | null) ?? booking;
    } catch (error) {
      // The cancellation stands; the refund stays 'Pending' for a retry.
      this.logger.warn(
        `Refund request failed for booking ${booking._id.toString()}: ${String(error)}`,
      );
      return booking;
    }
  }
}
