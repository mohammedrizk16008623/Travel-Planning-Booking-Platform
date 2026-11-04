import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';

import { ReferenceDataService } from '../reference-data.service';
import { ExchangeRate, RATES_BASE } from './exchange-rate.schema';
import { FxRatesClient } from './fxrates-client';
import { UsdRates } from './money';

export interface RatesResult {
  rates: UsdRates;
  /** The provider's date for these rates (ITN-18: "show the rate date"). */
  rateDate: string;
  fetchedAt: Date;
  /** True when today's fetch failed and older cached rates are used. */
  stale: boolean;
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * ITN-18: exchange rates "fetched once per day from a configured public
 * exchange-rate API and cached in the database. If the API is unavailable,
 * the last cached rates are used."
 *
 *   cached rates fetched today (UTC)?  -> use them, no API call
 *   otherwise call the API:
 *     success -> save to the cache, use them
 *     failure -> cached rates from an earlier day? use them (stale: true)
 *                none at all?                      -> 503
 */
@Injectable()
export class ExchangeRatesService {
  private readonly logger = new Logger(ExchangeRatesService.name);

  /**
   * The refresh currently in progress, if any. Requests arriving at the same
   * moment on a new day share this one API call instead of each spending
   * the provider's free quota.
   */
  private inFlight: Promise<RatesResult> | null = null;

  constructor(
    @InjectModel(ExchangeRate.name)
    private readonly exchangeRateModel: Model<ExchangeRate>,
    private readonly client: FxRatesClient,
    private readonly referenceData: ReferenceDataService,
  ) {}

  async getRates(): Promise<RatesResult> {
    const cached = await this.exchangeRateModel
      .findOne({ base: RATES_BASE })
      .lean()
      .exec();

    if (cached && utcDay(cached.fetchedAt) === utcDay(new Date())) {
      return {
        rates: cached.rates,
        rateDate: cached.rateDate,
        fetchedAt: cached.fetchedAt,
        stale: false,
      };
    }

    if (!this.inFlight) {
      this.inFlight = this.refresh(cached).finally(() => {
        this.inFlight = null;
      });
    }
    return this.inFlight;
  }

  private async refresh(cached: ExchangeRate | null): Promise<RatesResult> {
    let fetched: Awaited<ReturnType<FxRatesClient['fetchLatest']>>;
    try {
      fetched = await this.client.fetchLatest(
        await this.referenceData.supportedCurrencies(),
      );
    } catch (error) {
      // Never log the URL: it contains the API key.
      this.logger.warn(
        `Exchange-rate fetch failed: ${(error as Error).message}`,
      );
      if (cached) {
        return {
          rates: cached.rates,
          rateDate: cached.rateDate,
          fetchedAt: cached.fetchedAt,
          stale: true,
        };
      }
      throw new ServiceUnavailableException(
        'Exchange rates are currently unavailable. Try again later.',
      );
    }

    const fetchedAt = new Date();
    try {
      await this.exchangeRateModel
        .updateOne(
          { base: RATES_BASE },
          {
            $set: {
              rates: fetched.rates,
              rateDate: fetched.rateDate,
              fetchedAt,
            },
          },
          { upsert: true },
        )
        .exec();
    } catch (error) {
      // The rates are valid even if caching them failed (e.g. another
      // backend saved at the same moment); don't fail the request.
      this.logger.warn(
        `Could not cache exchange rates: ${(error as Error).message}`,
      );
    }

    return { ...fetched, fetchedAt, stale: false };
  }
}
