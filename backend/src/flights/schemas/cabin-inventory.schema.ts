import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { Types } from 'mongoose';
import { CABIN_CLASSES } from '../../itineraries/dto/itinerary-flights-query.dto';
import type { CabinClass } from '../../itineraries/flight-search.port';

const positiveNumber = (value: number) => Number.isFinite(value) && value > 0;

@Schema()
export class CabinInventory {
  _id!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: CABIN_CLASSES })
  cabinClass!: CabinClass;

  @Prop({ required: true, min: 1, validate: Number.isSafeInteger })
  totalSeats!: number;

  @Prop({ required: true, validate: positiveNumber })
  price!: number;

  @Prop({ required: true, min: 0, validate: Number.isSafeInteger })
  freeBaggageAllowance!: number;

  @Prop({ required: true, validate: positiveNumber })
  maxWeightPerBagKg!: number;

  // Booking writes must update these on the same cabin document so capacity
  // edits can compare against both values atomically.
  @Prop({ required: true, default: 0, min: 0, validate: Number.isSafeInteger })
  bookedSeats!: number;

  @Prop({ required: true, default: 0, min: 0, validate: Number.isSafeInteger })
  heldSeats!: number;
}

export const CabinInventorySchema =
  SchemaFactory.createForClass(CabinInventory);
