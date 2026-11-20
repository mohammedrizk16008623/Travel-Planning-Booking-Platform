import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export type BudgetEntryDocument = HydratedDocument<BudgetEntry>;

/** ITN-14: the four daily budget categories. */
export enum BudgetCategory {
  FOOD = 'food',
  ACCOMMODATION = 'accommodation',
  IN_CITY_TRANSPORT = 'in_city_transport',
  ACTIVITIES = 'activities',
}

/**
 * ITN-14: a non-negative budget entry for one itinerary day, in a chosen
 * currency. Linked to its day by `dayId` (follows the day through reorders);
 * `ownerId` is copied from the itinerary for a one-query ownership check.
 */
@Schema({
  collection: 'budget_entries',
  timestamps: true,
  optimisticConcurrency: true,
})
export class BudgetEntry {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  ownerId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'Itinerary', required: true })
  itineraryId!: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, required: true })
  dayId!: Types.ObjectId;

  @Prop({ type: String, required: true, enum: BudgetCategory })
  category!: BudgetCategory;

  @Prop({ required: true, min: 0 })
  amount!: number;

  @Prop({ required: true, uppercase: true })
  currency!: string;

  @Prop({ type: String, default: '', trim: true, maxlength: 200 })
  note!: string;

  createdAt!: Date;
  updatedAt!: Date;
}

export const BudgetEntrySchema = SchemaFactory.createForClass(BudgetEntry);

BudgetEntrySchema.index({ itineraryId: 1, dayId: 1 });
