import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ _id: false })
export class CancellationTier {
  @Prop({ required: true, min: 0 })
  daysBeforeCheckIn: number; // Integer >= 0 (must be unique per hotel policy)

  @Prop({ required: true, min: 0, max: 100 })
  refundPercentage: number; // 0 to 100%
}

export const CancellationTierSchema =
  SchemaFactory.createForClass(CancellationTier);

@Schema({ _id: false })
export class HotelPolicy {
  @Prop({
    required: true,
    default: '14:00',
    match: /^([01]\d|2[0-3]):([0-5]\d)$/,
  })
  checkInTime: string; // Standard 24h format e.g. "14:00" (HTL-09)

  @Prop({
    required: true,
    default: '11:00',
    match: /^([01]\d|2[0-3]):([0-5]\d)$/,
  })
  checkOutTime: string; // Standard 24h format e.g. "11:00" (HTL-09)

  @Prop({ type: [CancellationTierSchema], default: [] })
  cancellationTiers: CancellationTier[]; // Sorted descending by daysBeforeCheckIn (HTL-10)

  @Prop({ type: Date, default: Date.now })
  updatedAt: Date; // Used by PAY-02 to verify policy version/timestamp
}

export const HotelPolicySchema = SchemaFactory.createForClass(HotelPolicy);
