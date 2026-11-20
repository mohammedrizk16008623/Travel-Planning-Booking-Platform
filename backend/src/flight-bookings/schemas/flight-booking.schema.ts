import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

import {
  CabinClass,
  FlightBookingStatus,
  PassengerType,
} from '../flight-bookings.constants';
import type { RefundStatus } from '../flight-bookings.constants';

export type FlightBookingDocument = HydratedDocument<FlightBooking>;

/** Snapshot of an airport, so the booking stays readable if it changes. */
@Schema({ _id: false })
export class AirportSnapshot {
  @Prop({ required: true })
  iata!: string;

  @Prop({ required: true })
  name!: string;

  @Prop({ type: String })
  city?: string;

  @Prop({ required: true })
  countryCode!: string;

  /** IANA zone, used to show local times on the e-ticket. */
  @Prop({ required: true })
  timeZone!: string;
}
const AirportSnapshotSchema = SchemaFactory.createForClass(AirportSnapshot);

/**
 * One flight of the booking (one-way = 1 segment, round trip = 2). Prices,
 * baggage rules and the cancellation policy are copied at hold time: they
 * are the "agreed prices" and the policy applicable to the booking, so later
 * changes by the airline do not affect it.
 */
@Schema({ _id: false })
export class BookedSegment {
  @Prop({ type: Types.ObjectId, required: true })
  flightId!: Types.ObjectId;

  @Prop({ type: Types.ObjectId, required: true })
  airlineId!: Types.ObjectId;

  @Prop({ required: true })
  airlineName!: string;

  @Prop({ required: true })
  flightNumber!: string;

  @Prop({ type: AirportSnapshotSchema, required: true })
  origin!: AirportSnapshot;

  @Prop({ type: AirportSnapshotSchema, required: true })
  destination!: AirportSnapshot;

  /** UTC instants. */
  @Prop({ type: Date, required: true })
  departureTime!: Date;

  @Prop({ type: Date, required: true })
  arrivalTime!: Date;

  @Prop({ type: String, required: true, enum: CabinClass })
  cabinClass!: CabinClass;

  @Prop({ type: Object, required: true })
  fares!: { adult: number; child: number; infant: number };

  @Prop({ type: Object, required: true })
  baggage!: {
    includedBags: number;
    maxKgPerBag: number;
    extraBagPrice: number;
    maxExtraBags: number;
  };

  @Prop({ type: [Object], default: [] })
  cancellationTiers!: {
    hoursBeforeDeparture: number;
    refundPercentage: number;
  }[];

  /** Fares of all passengers on this flight. */
  @Prop({ required: true, min: 0 })
  fareTotal!: number;

  /** Extra bags of all passengers on this flight (0 until FLT-21). */
  @Prop({ required: true, min: 0, default: 0 })
  baggageTotal!: number;
}
const BookedSegmentSchema = SchemaFactory.createForClass(BookedSegment);

/** FLT-19: one traveller. */
@Schema({ _id: false })
export class Passenger {
  @Prop({ type: String, required: true, enum: PassengerType })
  type!: PassengerType;

  @Prop({ required: true, trim: true })
  firstName!: string;

  @Prop({ required: true, trim: true })
  lastName!: string;

  /** UTC midnight of the birth date. */
  @Prop({ type: Date, required: true })
  dateOfBirth!: Date;

  /** ISO 3166-1 alpha-2. */
  @Prop({ required: true })
  nationality!: string;

  @Prop({ type: String })
  passportNumber?: string;

  @Prop({ type: Date })
  passportExpiry?: Date;

  /** FLT-21: extra checked bags, on every flight of the booking. */
  @Prop({ required: true, min: 0, default: 0 })
  extraBags!: number;

  /** Issued on confirmation (FLT-23). */
  @Prop({ type: String })
  ticketNumber?: string;
}
const PassengerSchema = SchemaFactory.createForClass(Passenger);

@Schema({ timestamps: true, collection: 'flightbookings' })
export class FlightBooking {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true })
  userId!: Types.ObjectId;

  @Prop({ type: [BookedSegmentSchema], required: true })
  segments!: BookedSegment[];

  /** Ids of every flight in `segments`, for seat counting and FLT-29. */
  @Prop({ type: [Types.ObjectId], required: true })
  flightIds!: Types.ObjectId[];

  @Prop({ type: Object, required: true })
  passengerCounts!: { adults: number; children: number; infants: number };

  /** Seats taken on each flight: adults + children (infants sit on laps). */
  @Prop({ required: true, min: 1 })
  seats!: number;

  /** Empty until the passenger details are submitted (FLT-19). */
  @Prop({ type: [PassengerSchema], default: [] })
  passengers!: Passenger[];

  @Prop({ required: true })
  currency!: string;

  @Prop({ required: true, min: 0 })
  fareTotal!: number;

  @Prop({ required: true, min: 0, default: 0 })
  baggageTotal!: number;

  /** fareTotal + baggageTotal: the amount to pay. */
  @Prop({ required: true, min: 0 })
  totalPrice!: number;

  /** First departure and last arrival (UTC), for sorting and sweeps. */
  @Prop({ type: Date, required: true })
  departureTime!: Date;

  @Prop({ type: Date, required: true })
  arrivalTime!: Date;

  @Prop({
    type: String,
    required: true,
    enum: FlightBookingStatus,
    default: FlightBookingStatus.PENDING_PAYMENT,
  })
  status!: FlightBookingStatus;

  /** FLT-22: seats are held until this instant while Pending Payment. */
  @Prop({ type: Date, default: null })
  holdExpiresAt!: Date | null;

  @Prop({ type: Date, default: null })
  detailsSubmittedAt!: Date | null;

  /** Baggage and cancellation policies accepted before payment (6.4). */
  @Prop({ type: Date, default: null })
  policiesAcceptedAt!: Date | null;

  /** Unique 6-character reference, generated when payment succeeds. */
  @Prop({ type: String })
  bookingReference?: string;

  @Prop({ type: Date })
  confirmedAt?: Date;

  /** Payment id recorded by the payments module (PAY-01). */
  @Prop({ type: String })
  paymentId?: string;

  @Prop({ type: Date })
  cancelledAt?: Date;

  /** 'user' (FLT-26) or 'airline' (FLT-06). */
  @Prop({ type: String, enum: ['user', 'airline'] })
  cancelledBy?: 'user' | 'airline';

  @Prop({ type: String })
  cancellationReason?: string;

  @Prop({ type: Number })
  refundPercentage?: number;

  @Prop({ type: Number })
  refundAmount?: number;

  @Prop({
    type: String,
    enum: ['None', 'Pending', 'Refunded', 'Failed'],
    default: 'None',
  })
  refundStatus!: RefundStatus;

  @Prop({ type: String })
  refundId?: string;

  // Managed by Mongoose timestamps.
  createdAt!: Date;
  updatedAt!: Date;
}

export const FlightBookingSchema = SchemaFactory.createForClass(FlightBooking);

FlightBookingSchema.index(
  { bookingReference: 1 },
  {
    unique: true,
    partialFilterExpression: { bookingReference: { $type: 'string' } },
  },
);
// Seat counting per flight (FLT-22) and a flight's bookings (FLT-06, FLT-29).
FlightBookingSchema.index({ flightIds: 1, status: 1 });
// "My bookings" (FLT-25).
FlightBookingSchema.index({ userId: 1, status: 1, departureTime: 1 });
// Hold expiry and completion sweeps.
FlightBookingSchema.index({ status: 1, holdExpiresAt: 1 });
FlightBookingSchema.index({ status: 1, arrivalTime: 1 });
