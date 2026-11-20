import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import type { HydratedDocument } from 'mongoose';
import { BaggagePolicy, BaggagePolicySchema } from './baggage-policy.schema';
import {
  AirlineCancellationPolicy,
  AirlineCancellationPolicySchema,
} from './cancellation-policy.schema';

export type AirlineDocument = HydratedDocument<Airline>;

@Schema({ timestamps: true })
export class Airline {
  @Prop({ required: true, trim: true })
  name!: string;

  @Prop({ required: true, trim: true, uppercase: true, unique: true })
  code!: string;

  @Prop({ type: String, default: null })
  logoUrl!: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null, index: true })
  moderatorId!: Types.ObjectId | null;

  @Prop({ type: Boolean, default: true })
  isActive!: boolean;

  @Prop({ type: BaggagePolicySchema, default: null })
  baggagePolicy!: BaggagePolicy | null;

  @Prop({ type: AirlineCancellationPolicySchema, default: null })
  cancellationPolicy!: AirlineCancellationPolicy | null;
}

export const AirlineSchema = SchemaFactory.createForClass(Airline);
