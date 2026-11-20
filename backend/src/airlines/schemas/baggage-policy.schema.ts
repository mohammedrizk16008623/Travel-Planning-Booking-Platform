import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

@Schema({ _id: false })
export class BaggagePolicy {
  @Prop({
    required: true,
    validate: (value: number) => Number.isFinite(value) && value > 0,
  })
  extraBagPrice!: number;

  @Prop({ required: true, min: 0, validate: Number.isSafeInteger })
  maxExtraBagsPerPassenger!: number;
}

export const BaggagePolicySchema = SchemaFactory.createForClass(BaggagePolicy);
