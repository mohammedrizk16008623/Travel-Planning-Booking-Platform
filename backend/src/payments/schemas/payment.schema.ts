import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type PaymentDocument = HydratedDocument<Payment>;

export enum PaymentStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  CANCELED = 'canceled',
  RECONCILIATION_REQUIRED = 'reconciliation_required',
  RECONCILING = 'reconciling',
}

export enum BookingConfirmationStatus {
  NOT_REQUIRED = 'not_required',
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
}

export enum PaymentRefundStatus {
  NOT_REQUIRED = 'not_required',
  REQUIRED = 'required',
  REQUESTING = 'requesting',
  PENDING = 'pending',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  RECONCILIATION_REQUIRED = 'reconciliation_required',
}

export enum BookingType {
  FLIGHT = 'flight',
  HOTEL = 'hotel',
}

@Schema({
  collection: 'payments',
  timestamps: true,
})
export class Payment {
  createdAt!: Date;
  updatedAt!: Date;

  @Prop({ type: String })
  recoveryToken?: string;

  @Prop({ type: Date })
  recoveryLeaseExpiresAt?: Date;

  @Prop({
    required: true,
    enum: Object.values(BookingType),
  })
  bookingType!: BookingType;

  @Prop({
    required: true,
    trim: true,
  })
  bookingId!: string;

  @Prop({ unique: true, sparse: true })
  stripePaymentIntentId?: string;

  @Prop({
    required: true,
    min: 1,
  })
  amountMinor!: number;

  @Prop({
    required: true,
    uppercase: true,
    trim: true,
  })
  currency!: string;

  @Prop({ type: Date })
  holdExpiresAt?: Date;

  @Prop({
    required: true,
    enum: Object.values(PaymentStatus),
    default: PaymentStatus.PENDING,
  })
  status!: PaymentStatus;

  @Prop({
    type: String,
    enum: Object.values(BookingConfirmationStatus),
    default: BookingConfirmationStatus.NOT_REQUIRED,
    required: true,
  })
  bookingConfirmationStatus!: BookingConfirmationStatus;

  @Prop({
    type: String,
    enum: Object.values(PaymentRefundStatus),
    default: PaymentRefundStatus.NOT_REQUIRED,
    required: true,
  })
  refundStatus!: PaymentRefundStatus;

  @Prop({
    type: String,
    sparse: true,
  })
  stripeRefundId?: string;

  @Prop({ type: Date })
  refundRequestedAt?: Date;

  @Prop({ type: String })
  webhookProcessingToken?: string;

  @Prop({ type: Date })
  webhookProcessingLeaseExpiresAt?: Date;

  @Prop({ type: String })
  refundAllocationLockToken?: string;

  @Prop({ type: Date })
  refundAllocationLockUntil?: Date;
}

export const PaymentSchema = SchemaFactory.createForClass(Payment);

PaymentSchema.index(
  { bookingType: 1, bookingId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: {
        $in: [
          PaymentStatus.PENDING,
          PaymentStatus.PROCESSING,
          PaymentStatus.RECONCILIATION_REQUIRED,
          PaymentStatus.RECONCILING,
        ],
      },
    },
    name: 'unique_active_payment_per_booking',
  },
);
