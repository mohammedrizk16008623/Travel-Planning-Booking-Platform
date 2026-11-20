import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type ItineraryBookingDocument = HydratedDocument<ItineraryBooking>;

export const BOOKING_TYPES = ['hotel', 'flight'] as const;
export type BookingType = (typeof BOOKING_TYPES)[number];

/**
 * ITN-27: a confirmed flight or hotel booking linked to one itinerary day.
 *
 * Only the LINK is stored here; the booking itself stays in the hotel or
 * flight bookings module. The price and label are copied when linking (the
 * booking's price is fixed at booking time); the booking's CURRENT status is
 * checked again when the budget is built, so a booking cancelled later stops
 * counting.
 */
@Schema({ collection: 'itinerary_bookings', timestamps: true })
export class ItineraryBooking {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  ownerId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Itinerary', required: true })
  itineraryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  dayId!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: BOOKING_TYPES })
  type!: BookingType;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  bookingId!: Types.ObjectId;

  @Prop({ type: String, default: null })
  bookingReference!: string | null;

  @Prop({ required: true })
  label!: string;

  /** Price in the platform currency (PAY-04), never converted. */
  @Prop({ required: true, min: 0 })
  amount!: number;

  @Prop({ required: true })
  currency!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ItineraryBookingSchema =
  SchemaFactory.createForClass(ItineraryBooking);

// The same booking can be linked to an itinerary only once.
ItineraryBookingSchema.index(
  { itineraryId: 1, type: 1, bookingId: 1 },
  { unique: true },
);
ItineraryBookingSchema.index({ itineraryId: 1, dayId: 1 });
