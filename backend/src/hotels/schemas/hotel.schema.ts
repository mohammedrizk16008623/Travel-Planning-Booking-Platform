import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, SchemaTypes, Types } from 'mongoose';
import { HotelPolicy, HotelPolicySchema } from './hotel-policy.schema';

export type HotelDocument = Hotel & Document;

@Schema({ timestamps: true })
export class Hotel {
  @Prop({ required: true, trim: true })
  name: string;

  @Prop({ required: true, trim: true })
  address: string;

  // Must match official seeded Cities.csv city_id (e.g., 'cairo', 'dubai', 'london')
  @Prop({ required: true, index: true, lowercase: true, trim: true })
  cityId: string;

  // Must match official seeded Countries.csv code (e.g., 'EG', 'AE', 'GB')
  @Prop({ required: true, index: true, uppercase: true, trim: true })
  countryCode: string;

  @Prop({ required: true, trim: true })
  description: string;

  // GEN-08: Up to 5 JPG/PNG images (<= 5MB each), stored as server URLs
  @Prop({
    type: [String],
    default: [],
    validate: [
      (val: string[]) => val.length <= 5,
      'A hotel can have at most 5 photos (GEN-08)',
    ],
  })
  photos: string[];

  @Prop({ required: true, min: 1, max: 5 })
  starClass: number; // 1 to 5 stars (HTL-01)

  @Prop({ type: [String], default: [] })
  amenities: string[]; // e.g., ['WiFi', 'Pool', 'Gym']

  // Embedded HotelPolicy (HTL-09, HTL-10)
  @Prop({ type: HotelPolicySchema, default: () => ({}) })
  policy: HotelPolicy;

  // Updated by Alaa's Review service (HTL-23, HTL-24) and used in your search filter (HTL-12)
  // Default is null (or 0 with ratingsCount = 0) so HTL-12 can exclude unrated hotels when minRating filter is set
  @Prop({ type: Number, default: null, min: 1, max: 5, index: true })
  averageRating: number | null;

  @Prop({ type: Number, default: 0, min: 0 })
  ratingsCount: number;

  // ACC-13: Linked Hotel Moderator (1 moderator manages 1 assigned hotel)
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null, index: true })
  moderatorId: Types.ObjectId | null;

  // ACC-15: Admin can deactivate/reactivate a hotel. Deactivated hotels are hidden from search (HTL-11)
  @Prop({ type: Boolean, default: true, index: true })
  isActive: boolean;
}

export const HotelSchema = SchemaFactory.createForClass(Hotel);

// Compound index to speed up HTL-11 & HTL-12 search queries
HotelSchema.index({ isActive: 1, cityId: 1, averageRating: -1 });
HotelSchema.index({ isActive: 1, countryCode: 1, averageRating: -1 });
