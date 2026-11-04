import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import {
  ITINERARY_CITY_MODEL,
  ITINERARY_COUNTRY_MODEL,
  RefCity,
  RefCountry,
} from './schemas/reference-data.schema';

/**
 * Read-only checks against the seeded reference data (GEN-12), shared by the
 * activity, budget and transport-cost services.
 */
@Injectable()
export class ReferenceDataService {
  constructor(
    @InjectModel(ITINERARY_COUNTRY_MODEL)
    private readonly countryModel: Model<RefCountry>,
    @InjectModel(ITINERARY_CITY_MODEL)
    private readonly cityModel: Model<RefCity>,
  ) {}

  /** The supported currencies are the currency codes in Countries.csv. */
  async supportedCurrencies(): Promise<string[]> {
    const currencies = await this.countryModel.distinct('currency').exec();
    return currencies.map(String).sort();
  }

  async assertSupportedCurrency(currency: string): Promise<void> {
    const supported = await this.supportedCurrencies();
    if (!supported.includes(currency)) {
      throw new BadRequestException(
        `Unsupported currency: ${currency}. Supported: ${supported.join(', ')}`,
      );
    }
  }

  /** Throws 400 listing every city id that is not in the seeded list. */
  async assertCitiesExist(cityIds: string[]): Promise<void> {
    const unique = [...new Set(cityIds)];
    const found = await this.cityModel
      .find({ city_id: { $in: unique } })
      .select('city_id')
      .lean()
      .exec();
    const known = new Set(found.map((city) => city.city_id));
    const unknown = unique.filter((id) => !known.has(id));
    if (unknown.length > 0) {
      throw new BadRequestException(`Unknown city: ${unknown.join(', ')}`);
    }
  }
}
