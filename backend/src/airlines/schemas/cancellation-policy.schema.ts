import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ _id: false })
export class AirlineCancellationTier {
  @Prop({
    type: Number,
    required: true,
    min: 0,
    validate: Number.isSafeInteger,
  })
  daysBeforeDeparture!: number;

  @Prop({ type: Number, required: true, min: 0, max: 100 })
  refundPercentage!: number;
}

const AirlineCancellationTierSchema = SchemaFactory.createForClass(
  AirlineCancellationTier,
);

@Schema({ _id: false })
export class AirlineCancellationPolicy {
  @Prop({
    type: [AirlineCancellationTierSchema],
    default: [],
    validate: {
      validator: (tiers: AirlineCancellationTier[]) =>
        new Set(tiers.map((tier) => tier.daysBeforeDeparture)).size ===
        tiers.length,
      message: 'Cancellation tiers must have unique departure thresholds',
    },
  })
  tiers!: AirlineCancellationTier[];
}

export const AirlineCancellationPolicySchema = SchemaFactory.createForClass(
  AirlineCancellationPolicy,
);
