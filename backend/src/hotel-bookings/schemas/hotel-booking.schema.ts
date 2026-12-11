import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { HotelBookingStatus } from '../hotel-bookings.constants';

export type HotelBookingDocument = HydratedDocument<HotelBooking>;

/** One booked room inside a reservation (embedded, parent-owned data). */
@Schema({ _id: false })
export class BookedRoom {
  // Field name `roomId` is read by HotelsService (rooms.roomId).
  @Prop({ type: SchemaTypes.ObjectId, ref: 'Room', required: true })
  roomId!: Types.ObjectId;

  // Snapshots so the booking stays readable even if the room changes later.
  @Prop({ required: true })
  roomNumber!: string;

  @Prop({ required: true })
  roomType!: string;

  @Prop({ required: true, min: 0 })
  adults!: number;

  // Ages 0-17 (HTL-16)
  @Prop({ type: [Number], default: [] })
  childrenAges!: number[];

  // HTL-16: price per night at booking time; later price changes do not
  // affect existing reservations (HTL-05).
  @Prop({ required: true, min: 0.01 })
  pricePerNight!: number;

  @Prop({ required: true, min: 0 })
  subtotal!: number; // nights x pricePerNight
}

export const BookedRoomSchema = SchemaFactory.createForClass(BookedRoom);

// Collection name is fixed: HotelsService reads 'hotelbookings' directly.
@Schema({ timestamps: true, collection: 'hotelbookings' })
export class HotelBooking {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId!: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Hotel',
    required: true,
    index: true,
  })
  hotelId!: Types.ObjectId;

  @Prop({ type: [BookedRoomSchema], required: true })
  rooms!: BookedRoom[];

  // Stored at UTC midnight. Names are read by HotelsService.
  @Prop({ type: Date, required: true })
  checkInDate!: Date;

  @Prop({ type: Date, required: true })
  checkOutDate!: Date;

  @Prop({ required: true, min: 1 })
  nights!: number;

  // HTL-16: sum over rooms of nights x that room's price at booking time
  @Prop({ required: true, min: 0.01 })
  totalPrice!: number;

  // Currency snapshot for the price stored on this booking.
  // Existing reservations without a currency are not payable.
  @Prop({
    type: String,
    uppercase: true,
    match: /^[A-Z]{3}$/,
  })
  currency?: string;

  // Set only when the customer explicitly accepts policies.
  @Prop({ type: Date, default: null })
  policiesAcceptedAt!: Date | null;

  // Version of the hotel's policy accepted by the customer.
  @Prop({ type: Date, default: null })
  acceptedPolicyUpdatedAt!: Date | null;

  // HTL-21: the refund tiers of the accepted policy, so a later policy change
  // never alters this booking's refund. Absent on older bookings, which fall
  // back to the hotel's current tiers.
  @Prop({ type: [Object], default: undefined })
  acceptedCancellationTiers?: {
    daysBeforeCheckIn: number;
    refundPercentage: number;
  }[];

  // Set atomically when Stripe payment confirms this booking.
  @Prop({ type: String, index: true })
  stripePaymentIntentId?: string;

  @Prop({
    // Explicit type required for Mongoose schema initialization in Jest.
    type: String,
    required: true,
    enum: HotelBookingStatus,
    default: HotelBookingStatus.PENDING_PAYMENT,
  })
  status!: HotelBookingStatus;

  // HTL-18: 10-minute hold while Pending Payment
  @Prop({ type: Date, default: null })
  holdExpiresAt!: Date | null;

  // HTL-17: unique reference, generated once payment succeeds
  @Prop({ type: String })
  bookingReference?: string;

  @Prop({ type: Date })
  confirmedAt?: Date;

  // HTL-21: cancellation + refund (the refund record itself is PAY-03)
  @Prop({ type: Date })
  cancelledAt?: Date;

  @Prop({ type: Number })
  refundPercentage?: number;

  @Prop({ type: Number })
  refundAmount?: number;

  @Prop({
    type: String,
    enum: ['None', 'Pending', 'Refunded', 'Failed'],
    default: 'None',
  })
  refundStatus!: 'None' | 'Pending' | 'Refunded' | 'Failed';

  @Prop({ type: String })
  refundId?: string;

  // Automatically managed by Mongoose timestamps.
  createdAt!: Date;
  updatedAt!: Date;
}

export const HotelBookingSchema = SchemaFactory.createForClass(HotelBooking);

// Unique reference, only for bookings that already have one.
HotelBookingSchema.index(
  { bookingReference: 1 },
  {
    unique: true,
    partialFilterExpression: { bookingReference: { $type: 'string' } },
  },
);

// Overlap checks (HTL-18) and HotelsService availability queries.
HotelBookingSchema.index({
  'rooms.roomId': 1,
  checkInDate: 1,
  checkOutDate: 1,
});
// "My reservations" (HTL-20) and moderator view (HTL-22).
HotelBookingSchema.index({ userId: 1, status: 1, checkInDate: 1 });
HotelBookingSchema.index({ hotelId: 1, status: 1, checkInDate: 1 });
// Hold expiry sweep.
HotelBookingSchema.index({ status: 1, holdExpiresAt: 1 });
// Lifecycle sweep Confirmed -> Completed.
HotelBookingSchema.index({ status: 1, checkOutDate: 1 });
