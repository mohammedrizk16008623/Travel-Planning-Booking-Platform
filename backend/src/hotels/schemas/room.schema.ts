import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, SchemaTypes, Types } from 'mongoose';

export type RoomDocument = Room & Document;

export enum RoomType {
  SINGLE = 'Single',
  DOUBLE = 'Double',
  TWIN = 'Twin',
  SUITE = 'Suite',
  DELUXE = 'Deluxe',
  FAMILY = 'Family',
}

@Schema({ timestamps: true })
export class Room {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Hotel',
    required: true,
    index: true,
  })
  hotelId: Types.ObjectId;

  // HTL-03: Unique room number/name within the hotel (enforced via compound index below)
  @Prop({ required: true, trim: true })
  roomNumber: string; // e.g., "101", "204B", "Presidential Suite 1"

  @Prop({ required: true, enum: RoomType })
  type: RoomType;

  @Prop({ required: true, min: 1 })
  beds: number; // Integer >= 1

  @Prop({ required: true, min: 1, index: true })
  maxOccupancy: number; // Integer >= 1 (HTL-03, HTL-11, HTL-16)

  @Prop({ required: true, min: 0.01, index: true })
  pricePerNight: number; // Must be > 0 (HTL-03, HTL-12)

  // HTL-06: Moderator can deactivate a room (excluded from search).
  @Prop({ type: Boolean, default: true, index: true })
  isActive: boolean;

  // HTL-06: Deletion is ONLY allowed for rooms that have never been reserved.
  // Alaa sets this to true whenever a booking is created for this room (or you query HotelBooking.exists).
  @Prop({ type: Boolean, default: false })
  hasBeenReserved: boolean;
}

export const RoomSchema = SchemaFactory.createForClass(Room);

// HTL-03: Room number/name must be unique within the same hotel
RoomSchema.index({ hotelId: 1, roomNumber: 1 }, { unique: true });

// Compound index for fast available room lookups (HTL-11, HTL-15)
RoomSchema.index({
  hotelId: 1,
  isActive: 1,
  pricePerNight: 1,
  maxOccupancy: -1,
});
