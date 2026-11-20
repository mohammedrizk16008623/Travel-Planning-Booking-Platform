import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { SchemaTypes, Types } from 'mongoose';
import { CabinInventory, CabinInventorySchema } from './cabin-inventory.schema';

export enum FlightStatus {
  SCHEDULED = 'Scheduled',
  CANCELLED = 'Cancelled',
  DEPARTED = 'Departed',
}

@Schema({ timestamps: true, collection: 'flights' })
export class Flight {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Airline', required: true })
  airlineId!: Types.ObjectId;

  @Prop({ required: true, trim: true, uppercase: true })
  flightNumber!: string;

  @Prop({ required: true, trim: true, uppercase: true })
  departureAirport!: string;

  @Prop({ required: true, trim: true, uppercase: true })
  arrivalAirport!: string;

  @Prop({ type: Date, required: true })
  departureTimeUtc!: Date;

  @Prop({ type: Date, required: true })
  arrivalTimeUtc!: Date;

  @Prop({ required: true })
  departureLocalDate!: string;

  @Prop({ enum: FlightStatus, default: FlightStatus.SCHEDULED, required: true })
  status!: FlightStatus;

  // Set in the same transaction that creates a booking, including a
  // pending booking. Keep as true even after cancellations and expiry.
  @Prop({ default: false })
  hasBookings!: boolean;

  @Prop({ type: [CabinInventorySchema], default: [] })
  cabins!: CabinInventory[];
}

export const FlightSchema = SchemaFactory.createForClass(Flight);
FlightSchema.index(
  { airlineId: 1, flightNumber: 1, departureLocalDate: 1 },
  { unique: true },
);
FlightSchema.index({
  departureAirport: 1,
  arrivalAirport: 1,
  departureLocalDate: 1,
  status: 1,
  departureTimeUtc: 1,
  _id: 1,
});
