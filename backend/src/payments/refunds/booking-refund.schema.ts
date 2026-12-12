import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { BookingType } from '../schemas/payment.schema';

export type BookingRefundDocument = HydratedDocument<BookingRefund>;

export enum BookingRefundStatus {
  READY = 'ready',
  REQUESTING = 'requesting',
  PENDING = 'pending',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  RECONCILIATION_REQUIRED = 'reconciliation_required',
}

/**
 * PAY-03: one refund of a booking's payment through Stripe, for one reason
 * (a cancellation, or the fare difference of a flight change). The unique
 * index makes each refund happen at most once, also when it is requested
 * twice at the same moment or retried later.
 */
@Schema({ collection: 'booking_refunds', timestamps: true })
export class BookingRefund {
  @Prop({ type: String, required: true, enum: Object.values(BookingType) })
  bookingType!: BookingType;

  @Prop({ type: String, required: true })
  bookingId!: string;

  /**
   * 'cancellation', or e.g. 'change:0' for the first flight change. A refund
   * spread over several charges adds '#2', '#3' (see refund-parts.ts).
   */
  @Prop({ type: String, required: true })
  reason!: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Payment', required: true })
  paymentId!: Types.ObjectId;

  @Prop({ type: Number, required: true, min: 1 })
  amountMinor!: number;

  @Prop({ type: String, required: true, uppercase: true })
  currency!: string;

  @Prop({
    type: String,
    required: true,
    enum: Object.values(BookingRefundStatus),
    default: BookingRefundStatus.READY,
  })
  status!: BookingRefundStatus;

  @Prop({ type: String })
  stripeRefundId?: string;

  @Prop({ type: String })
  failureReason?: string;

  createdAt!: Date;
  updatedAt!: Date;

  @Prop({ type: Date, default: null })
  lastReconciledAt?: Date | null;

  @Prop({ type: Date, default: null })
  resolvedAt?: Date | null;

  @Prop({ type: Date, default: null })
  notificationSentAt?: Date | null;

  @Prop({ type: String, default: null })
  reconciliationError?: string | null;
}

export const BookingRefundSchema = SchemaFactory.createForClass(BookingRefund);

BookingRefundSchema.index(
  { bookingType: 1, bookingId: 1, reason: 1 },
  { unique: true, name: 'one_refund_per_booking_reason' },
);
BookingRefundSchema.index({ paymentId: 1 });
BookingRefundSchema.index({ stripeRefundId: 1 }, { sparse: true });

BookingRefundSchema.index({
  status: 1,
  updatedAt: 1,
});

BookingRefundSchema.index({
  notificationSentAt: 1,
  status: 1,
});
