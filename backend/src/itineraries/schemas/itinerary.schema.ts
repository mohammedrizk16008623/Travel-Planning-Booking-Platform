import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type ItineraryDocument = HydratedDocument<Itinerary>;

export enum ItineraryVisibility {
  PRIVATE = 'private',
  PUBLIC = 'public',
}

/** ITN-05: an itinerary has at most 60 days. */
export const MAX_ITINERARY_DAYS = 60;

/**
 * A day is embedded inside its itinerary (bounded, parent-owned data).
 *
 * Day number and date are deliberately NOT stored: they are derived from the
 * day's position in the `days` array and the itinerary start date, so adding,
 * deleting or reordering days can never leave stale numbers or dates behind.
 */
@Schema({ _id: true })
export class ItineraryDay {
  _id!: Types.ObjectId;

  /** ITN-09: every day has a city (city_id from the seeded `cities` collection). */
  @Prop({ required: true, trim: true })
  cityId!: string;

  @Prop({ type: String, default: '', trim: true, maxlength: 1000 })
  notes!: string;
}

export const ItineraryDaySchema = SchemaFactory.createForClass(ItineraryDay);

/** Attribution snapshot kept on clones (ITN-21). */
@Schema({ _id: false })
export class ClonedFrom {
  @Prop({ type: SchemaTypes.ObjectId, required: true })
  itineraryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  authorId!: Types.ObjectId;

  /** Copied at clone time so attribution survives if the original is deleted. */
  @Prop({ required: true })
  authorName!: string;
}

export const ClonedFromSchema = SchemaFactory.createForClass(ClonedFrom);

@Schema({
  timestamps: true,
  // Concurrent saves of the same itinerary (e.g. two tabs) fail with a
  // VersionError instead of silently overwriting each other.
  optimisticConcurrency: true,
})
export class Itinerary {
  /** Owner comes from the authenticated user, never from the request body. */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  ownerId!: Types.ObjectId;

  /** ITN-01: required, max 100 characters. */
  @Prop({ required: true, trim: true, maxlength: 100 })
  title!: string;

  /** ITN-01: one or more country codes from the seeded `countries` collection. */
  @Prop({ type: [String], required: true })
  countries!: string[];

  /** ITN-01: stored as UTC midnight; day dates derive from it (ITN-05). */
  @Prop({ type: Date, required: true })
  startDate!: Date;

  /** ITN-01: private by default. ITN-20: can be switched to public. */
  @Prop({
    type: String,
    enum: ItineraryVisibility,
    default: ItineraryVisibility.PRIVATE,
  })
  visibility!: ItineraryVisibility;

  /**
   * GEN-10 hook: set by the admin moderation flow (not part of this module).
   * Hidden itineraries are visible only to their author and admins.
   */
  @Prop({ default: false })
  isHidden!: boolean;

  @Prop({ type: [ItineraryDaySchema], default: [] })
  days!: Types.DocumentArray<ItineraryDay>;

  @Prop({ type: ClonedFromSchema, default: null })
  clonedFrom!: ClonedFrom | null;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ItinerarySchema = SchemaFactory.createForClass(Itinerary);

// ITN-03: "my itineraries, most recently updated first".
ItinerarySchema.index({ ownerId: 1, updatedAt: -1 });
