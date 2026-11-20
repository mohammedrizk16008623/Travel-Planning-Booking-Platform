import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type ActivityDocument = HydratedDocument<Activity>;

/** GEN-08: at most 5 images per activity. */
export const MAX_ACTIVITY_IMAGES = 5;

/** ITN-10: optional cost, counted under "Activities" in the budget (ITN-14). */
@Schema({ _id: false })
export class ActivityCost {
  @Prop({ required: true, min: 0 })
  amount!: number;

  /** A currency code from the seeded countries list (e.g. "EGP"). */
  @Prop({ required: true, uppercase: true })
  currency!: string;
}

export const ActivityCostSchema = SchemaFactory.createForClass(ActivityCost);

/** ITN-12 / GEN-08: an uploaded image stored on the server. */
@Schema({ _id: true })
export class ActivityImage {
  _id!: Types.ObjectId;

  /** Random server-generated file name; never the uploader's file name. */
  @Prop({ required: true })
  fileName!: string;

  @Prop({ required: true, enum: ['image/jpeg', 'image/png'] })
  mimeType!: string;

  @Prop({ required: true })
  size!: number;

  @Prop({ type: Date, default: () => new Date() })
  uploadedAt!: Date;
}

export const ActivityImageSchema = SchemaFactory.createForClass(ActivityImage);

/**
 * ITN-10: an activity on one itinerary day.
 *
 * Stored in its own collection (the hybrid model) and linked to its day by
 * `dayId`, so it follows the day through reorders. `ownerId` is copied from
 * the itinerary: ownership never changes (clones create new activities), so
 * the copy cannot go stale, and it makes the ownership check one query.
 */
@Schema({ timestamps: true, optimisticConcurrency: true })
export class Activity {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  ownerId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Itinerary', required: true })
  itineraryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  dayId!: Types.ObjectId;

  @Prop({ required: true, trim: true, maxlength: 100 })
  name!: string;

  @Prop({ type: String, default: '', trim: true, maxlength: 2000 })
  description!: string;

  /** Time of day "HH:mm". The date comes from the day's position. */
  @Prop({ type: String, default: null })
  time!: string | null;

  @Prop({ type: ActivityCostSchema, default: null })
  cost!: ActivityCost | null;

  @Prop({ type: [ActivityImageSchema], default: [] })
  images!: Types.DocumentArray<ActivityImage>;

  createdAt!: Date;
  updatedAt!: Date;
}

export const ActivitySchema = SchemaFactory.createForClass(Activity);

// Activities of an itinerary (detail view, cascade delete) and of one day.
// The ownership check on /api/activities/:id uses the unique _id index.
ActivitySchema.index({ itineraryId: 1, dayId: 1 });
// Finding which activity (and so which itinerary) an image belongs to,
// on every image request.
ActivitySchema.index({ 'images.fileName': 1 });
