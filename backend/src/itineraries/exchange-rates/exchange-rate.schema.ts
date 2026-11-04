import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type ExchangeRateDocument = HydratedDocument<ExchangeRate>;

/** All rates are fetched relative to one base; any pair converts via it. */
export const RATES_BASE = 'USD';

/**
 * ITN-18: the cached exchange rates ("fetched once per day ... and cached in
 * the database"). One document per base currency, replaced by each fetch.
 * Kept in the shared database, so once any team member's backend has
 * fetched today's rates, everyone's backend uses them.
 */
@Schema({ collection: 'exchange_rates', versionKey: false })
export class ExchangeRate {
  @Prop({ required: true, unique: true })
  base!: string;

  /** 1 base = rates[code] units of `code`. */
  @Prop({ type: Object, required: true })
  rates!: Record<string, number>;

  /** The date the provider says the rates are for (shown to the user). */
  @Prop({ required: true })
  rateDate!: string;

  /** When this backend fetched them ("once per day" is decided from this). */
  @Prop({ type: Date, required: true })
  fetchedAt!: Date;
}

export const ExchangeRateSchema = SchemaFactory.createForClass(ExchangeRate);
