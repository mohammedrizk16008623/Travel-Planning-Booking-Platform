import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type StripeWebhookEventDocument = HydratedDocument<StripeWebhookEvent>;

export enum WebhookEventStatus {
  PROCESSING = 'processing',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

@Schema({
  collection: 'stripe_webhook_events',
  timestamps: true,
})
export class StripeWebhookEvent {
  @Prop({ required: true, unique: true })
  stripeEventId!: string;

  @Prop({ required: true })
  eventType!: string;

  @Prop({
    required: true,
    enum: Object.values(WebhookEventStatus),
    default: WebhookEventStatus.PROCESSING,
  })
  status!: WebhookEventStatus;

  @Prop()
  paymentIntentId?: string;

  @Prop()
  errorMessage?: string;

  @Prop({ type: String })
  processingToken?: string;

  @Prop({ type: Date })
  processingLeaseExpiresAt?: Date;

  createdAt!: Date;
  updatedAt!: Date;
}

export const StripeWebhookEventSchema =
  SchemaFactory.createForClass(StripeWebhookEvent);
