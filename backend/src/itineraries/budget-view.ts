import { Types } from 'mongoose';

import { BudgetCategory } from './schemas/budget-entry.schema';
import { TransportMode } from './schemas/transport-cost.schema';

/** Minimal shapes needed to build views (documents and lean objects). */
export interface BudgetEntrySource {
  _id: Types.ObjectId;
  itineraryId: Types.ObjectId;
  dayId: Types.ObjectId;
  category: BudgetCategory;
  amount: number;
  currency: string;
  note?: string;
}

export interface TransportCostSource {
  _id: Types.ObjectId;
  itineraryId: Types.ObjectId;
  dayId: Types.ObjectId;
  mode: TransportMode;
  fromCityId: string;
  toCityId: string;
  amount: number;
  currency: string;
  note?: string;
}

export function toBudgetEntryView(source: BudgetEntrySource) {
  return {
    id: source._id.toString(),
    itineraryId: source.itineraryId.toString(),
    dayId: source.dayId.toString(),
    category: source.category,
    amount: source.amount,
    currency: source.currency,
    note: source.note ?? '',
  };
}

export function toTransportCostView(source: TransportCostSource) {
  return {
    id: source._id.toString(),
    itineraryId: source.itineraryId.toString(),
    dayId: source.dayId.toString(),
    mode: source.mode,
    fromCityId: source.fromCityId,
    toCityId: source.toCityId,
    amount: source.amount,
    currency: source.currency,
    note: source.note ?? '',
  };
}

export type BudgetEntryView = ReturnType<typeof toBudgetEntryView>;
export type TransportCostView = ReturnType<typeof toTransportCostView>;
