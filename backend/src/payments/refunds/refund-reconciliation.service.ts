import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import type Stripe from 'stripe';

import { NotificationsService } from '../../notifications/notifications.service';
import { HotelBooking } from '../../hotel-bookings/schemas/hotel-booking.schema';
import { FlightBooking } from '../../flight-bookings/schemas/flight-booking.schema';
import {
  BookingType,
  bookingTypeOfPayment,
  Payment,
} from '../schemas/payment.schema';
import { toStripeMinorUnits } from '../stripe-booking-money';
import {
  BookingRefund,
  BookingRefundDocument,
  BookingRefundStatus,
} from './booking-refund.schema';
import { REFUNDS_STRIPE } from './booking-refunds.service';
import type { StripeProvider } from './booking-refunds.service';
import {
  baseReason,
  publicRefundStatus,
  refundPartsFilter,
} from './refund-parts';
import { HotelBookingStatus } from '../../hotel-bookings/hotel-bookings.constants';
import { FlightBookingStatus } from '../../flight-bookings/flight-bookings.constants';

@Injectable()
export class RefundReconciliationService {
  private readonly logger = new Logger(RefundReconciliationService.name);

  constructor(
    @InjectModel(BookingRefund.name)
    private readonly refunds: Model<BookingRefund>,

    @InjectModel(Payment.name)
    private readonly payments: Model<Payment>,

    @InjectModel(HotelBooking.name)
    private readonly hotels: Model<HotelBooking>,

    @InjectModel(FlightBooking.name)
    private readonly flights: Model<FlightBooking>,

    private readonly notifications: NotificationsService,

    @Inject(REFUNDS_STRIPE)
    private readonly stripe: StripeProvider,
  ) {}

  private statusOf(stripeRefund: Stripe.Refund) {
    if (stripeRefund.status === 'succeeded') {
      return BookingRefundStatus.SUCCEEDED;
    }

    if (
      stripeRefund.status === 'failed' ||
      stripeRefund.status === 'canceled'
    ) {
      return BookingRefundStatus.FAILED;
    }

    return BookingRefundStatus.PENDING;
  }

  private publicStatus(status: BookingRefundStatus) {
    if (status === BookingRefundStatus.SUCCEEDED) {
      return 'Refunded' as const;
    }

    if (status === BookingRefundStatus.FAILED) {
      return 'Failed' as const;
    }

    return 'Pending' as const;
  }

  private async findStripeRefund(
    record: BookingRefundDocument,
  ): Promise<Stripe.Refund | null> {
    const stripe = this.stripe();

    if (record.stripeRefundId) {
      return stripe.refunds.retrieve(record.stripeRefundId);
    }

    const payment = await this.payments.findById(record.paymentId).exec();

    if (!payment?.stripePaymentIntentId) {
      return null;
    }

    // Stripe does not offer a metadata filter for listing refunds.
    // Search every page for the matching local operation ID.
    let cursor: string | undefined;
    let match: Stripe.Refund | null = null;

    for (;;) {
      const page = await stripe.refunds.list({
        payment_intent: payment.stripePaymentIntentId,
        limit: 100,
        ...(cursor ? { starting_after: cursor } : {}),
      });

      for (const item of page.data) {
        if (item.metadata?.localRefundId === record._id.toString()) {
          if (match) {
            throw new Error(
              'Multiple Stripe refunds match one local operation',
            );
          }

          match = item;
        }
      }

      if (!page.has_more) break;

      const last = page.data[page.data.length - 1];

      if (!last) {
        throw new Error('Invalid Stripe refund pagination');
      }

      cursor = last.id;
    }

    return match;
  }

  private async syncBooking(
    record: BookingRefundDocument,
  ): Promise<string | null> {
    if (!Types.ObjectId.isValid(record.bookingId)) {
      return null;
    }

    const bookingId = new Types.ObjectId(record.bookingId);

    // The booking shows one refund, also when it came from several charges.
    const parts = await this.refunds
      .find(refundPartsFilter(record))
      .sort({ _id: 1 })
      .exec();
    const status = publicRefundStatus(parts.map((part) => part.status));
    const reason = baseReason(record.reason);
    const refundId = (
      parts.find((part) => part.reason === reason) ?? record
    )._id.toString();

    if (record.bookingType === BookingType.HOTEL) {
      const booking = await this.hotels.findById(bookingId).exec();

      if (!booking) return null;

      if (reason === 'cancellation') {
        await this.hotels
          .updateOne(
            {
              _id: bookingId,
              status: HotelBookingStatus.CANCELLED,
            },
            {
              $set: {
                refundStatus: status,
                refundId,
              },
            },
          )
          .exec();
      }

      return booking.userId.toString();
    }

    if (record.bookingType === BookingType.FLIGHT) {
      const booking = await this.flights.findById(bookingId).exec();

      if (!booking) return null;

      if (reason === 'cancellation') {
        await this.flights
          .updateOne(
            {
              _id: bookingId,
              status: FlightBookingStatus.CANCELLED,
            },
            {
              $set: {
                refundStatus: status,
                refundId,
              },
            },
          )
          .exec();
      } else {
        const match = /^change:(\d+)$/.exec(reason);

        if (match) {
          const index = Number(match[1]);

          if (
            Number.isSafeInteger(index) &&
            index >= 0 &&
            index < (booking.changes?.length ?? 0)
          ) {
            await this.flights
              .updateOne(
                { _id: bookingId },
                {
                  $set: {
                    [`changes.${index}.refundStatus`]: status,
                    [`changes.${index}.refundId`]: refundId,
                  },
                },
              )
              .exec();
          }
        }
      }

      return booking.userId.toString();
    }

    return null;
  }

  private async notifyFinal(record: BookingRefundDocument, userId: string) {
    if (
      record.status !== BookingRefundStatus.SUCCEEDED &&
      record.status !== BookingRefundStatus.FAILED
    ) {
      return;
    }

    if (record.notificationSentAt) return;

    const succeeded = record.status === BookingRefundStatus.SUCCEEDED;
    const amount = record.amountMinor / toStripeMinorUnits(1, record.currency);

    await this.notifications.notify(
      userId,
      {
        type: 'payment_refund_updated',
        title: succeeded ? 'Refund completed' : 'Refund failed',
        message: succeeded
          ? `Your refund of ${amount} ${record.currency} has been completed.`
          : `Your refund could not be completed. Please contact support.`,
        data: {
          refundId: record._id.toString(),
          bookingId: record.bookingId,
          bookingType: record.bookingType,
          status: this.publicStatus(record.status),
          amountMinor: record.amountMinor,
          currency: record.currency,
        },
      },
      {
        dedupeKey: `pay03:refund:${record._id.toString()}:${record.status}`,
      },
    );

    await this.refunds
      .updateOne(
        { _id: record._id, status: record.status },
        { $set: { notificationSentAt: new Date() } },
      )
      .exec();
  }

  /** Verified webhook events use the same booking and inbox projection as recovery. */
  async applyStripeEvent(refund: Stripe.Refund): Promise<boolean> {
    // Recovery handles an event that arrives before the Stripe ID is saved.
    const record = await this.refunds
      .findOne({ stripeRefundId: refund.id })
      .exec();
    if (!record) return false;

    const payment = await this.payments.findById(record.paymentId).exec();
    const intent =
      typeof refund.payment_intent === 'string'
        ? refund.payment_intent
        : refund.payment_intent?.id;
    if (
      !payment?.stripePaymentIntentId ||
      bookingTypeOfPayment(payment.bookingType) !== record.bookingType ||
      payment.bookingId !== record.bookingId ||
      payment.stripePaymentIntentId !== intent ||
      refund.amount !== record.amountMinor ||
      refund.currency.toUpperCase() !== record.currency
    ) {
      return false;
    }

    const status = this.statusOf(refund);
    if (status === BookingRefundStatus.PENDING) return true;

    const mayChange =
      record.status !== BookingRefundStatus.FAILED &&
      (record.status !== BookingRefundStatus.SUCCEEDED ||
        refund.status === 'failed');
    if (mayChange && status !== record.status) {
      await this.refunds
        .updateOne(
          { _id: record._id, stripeRefundId: refund.id, status: record.status },
          {
            $set: {
              status,
              lastReconciledAt: new Date(),
              resolvedAt: new Date(),
              reconciliationError: null,
              notificationSentAt: null,
            },
          },
        )
        .exec();
    }
    await this.reconcile(record._id.toString());
    return true;
  }

  async reconcile(refundId: string): Promise<void> {
    if (!Types.ObjectId.isValid(refundId)) {
      throw new NotFoundException('Refund not found');
    }

    let record = await this.refunds.findById(refundId).exec();

    if (!record) {
      throw new NotFoundException('Refund not found');
    }

    if (
      record.status !== BookingRefundStatus.SUCCEEDED &&
      record.status !== BookingRefundStatus.FAILED
    ) {
      try {
        const stripeRefund = await this.findStripeRefund(record);

        if (!stripeRefund) {
          // No match does not prove the original request failed.
          // Never create a new refund from this recovery path.
          await this.refunds
            .updateOne(
              { _id: record._id, status: record.status },
              {
                $set: {
                  status: BookingRefundStatus.RECONCILIATION_REQUIRED,
                  lastReconciledAt: new Date(),
                  reconciliationError:
                    'No matching Stripe refund found; manual review may be required',
                },
              },
            )
            .exec();

          return;
        }

        const payment = await this.payments.findById(record.paymentId).exec();

        const intent =
          typeof stripeRefund.payment_intent === 'string'
            ? stripeRefund.payment_intent
            : stripeRefund.payment_intent?.id;

        if (
          !payment?.stripePaymentIntentId ||
          intent !== payment.stripePaymentIntentId ||
          stripeRefund.amount !== record.amountMinor ||
          stripeRefund.currency.toUpperCase() !== record.currency
        ) {
          throw new Error('Stripe refund does not match the original payment');
        }

        const status = this.statusOf(stripeRefund);

        await this.refunds
          .updateOne(
            { _id: record._id, status: record.status },
            {
              $set: {
                stripeRefundId: stripeRefund.id,
                status,
                lastReconciledAt: new Date(),
                reconciliationError: null,
                ...(status === BookingRefundStatus.SUCCEEDED ||
                status === BookingRefundStatus.FAILED
                  ? { resolvedAt: new Date() }
                  : {}),
              },
            },
          )
          .exec();
      } catch (error) {
        this.logger.warn(
          `Could not reconcile refund ${refundId}: ${String(error)}`,
        );
        throw error;
      }
    }

    record = await this.refunds.findById(refundId).exec();

    if (!record) {
      throw new NotFoundException('Refund not found');
    }

    const owner = await this.syncBooking(record);

    if (owner) {
      await this.notifyFinal(record, owner);
    }
  }
}
