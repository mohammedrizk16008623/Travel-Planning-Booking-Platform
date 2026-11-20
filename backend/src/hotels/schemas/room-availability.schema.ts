import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, SchemaTypes, Types } from 'mongoose';

export type RoomAvailabilityDocument = RoomAvailability & Document;

export enum AvailabilityRangeType {
  BOOKABLE = 'BOOKABLE', // HTL-04: Date range when the room is open for booking
  BLOCKED = 'BLOCKED', // HTL-06: Date range blocked by the moderator (e.g. maintenance)
}

@Schema({ timestamps: true })
export class RoomAvailability {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Hotel',
    required: true,
    index: true,
  })
  hotelId: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Room',
    required: true,
    index: true,
  })
  roomId: Types.ObjectId;

  @Prop({ required: true, enum: AvailabilityRangeType, index: true })
  type: AvailabilityRangeType;

  // Store normalized to UTC midnight (00:00:00.000Z)
  @Prop({ required: true, type: Date, index: true })
  startDate: Date;

  // Store normalized to UTC midnight (00:00:00.000Z); must satisfy endDate > startDate
  @Prop({ required: true, type: Date, index: true })
  endDate: Date;

  @Prop({ trim: true })
  reason?: string; // Optional note when blocking dates (HTL-06)
}

export const RoomAvailabilitySchema =
  SchemaFactory.createForClass(RoomAvailability);

// Index for fast range-overlap queries across a room or entire hotel
RoomAvailabilitySchema.index({ roomId: 1, type: 1, startDate: 1, endDate: 1 });
RoomAvailabilitySchema.index({ hotelId: 1, type: 1, startDate: 1, endDate: 1 });
