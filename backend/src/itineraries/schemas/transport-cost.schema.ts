import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type TransportCostDocument = HydratedDocument<TransportCost>;

/**
 * ITN-16: how the traveller moves between cities. The sheet names the field
 * ("mode") but not its values; this list is the team's assumption.
 */
export enum TransportMode {
  FLIGHT = 'flight',
  TRAIN = 'train',
  BUS = 'bus',
  CAR = 'car',
  FERRY = 'ferry',
  OTHER = 'other',
}

/**
 * ITN-16: an intercity transport cost (mode, from-city, to-city, amount,
 * currency, day). Kept separate from daily budget entries because ITN-14
 * treats intercity transport as its own part of the total.
 */
@Schema({
  collection: 'transport_costs',
  timestamps: true,
  optimisticConcurrency: true,
})
export class TransportCost {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  ownerId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Itinerary', required: true })
  itineraryId!: Types.ObjectId;

  /** The day of travel. */
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  dayId!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: TransportMode })
  mode!: TransportMode;

  /** city_id values from the seeded cities list. */
  @Prop({ required: true })
  fromCityId!: string;

  @Prop({ required: true })
  toCityId!: string;

  @Prop({ required: true, min: 0 })
  amount!: number;

  @Prop({ required: true, uppercase: true })
  currency!: string;

  @Prop({ type: String, default: '', trim: true, maxlength: 200 })
  note!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export const TransportCostSchema = SchemaFactory.createForClass(TransportCost);

TransportCostSchema.index({ itineraryId: 1, dayId: 1 });
