import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { RATES_BASE } from './exchange-rate.schema';

/** Injection token for `fetch`, so tests can replace the network call. */
export const FETCH_FN = Symbol('FETCH_FN');
export type FetchFn = typeof fetch;

export const DEFAULT_FXRATES_URL = 'https://api.fxratesapi.com/latest';
const TIMEOUT_MS = 5000;

export interface FetchedRates {
  /** 1 USD = rates[code] units of `code`. */
  rates: Record<string, number>;
  /** 'YYYY-MM-DD' */
  rateDate: string;
}

/**
 * The ONLY place that knows FXRatesAPI's request and response format.
 *
 * NOT YET VERIFIED against the live API (this development environment could
 * not reach it). Assumed format, from the provider's documentation as
 * remembered:
 *   GET {FXRATES_API_URL}?base=USD&currencies=EGP,EUR,...&api_key=KEY
 *   -> { "success": true, "base": "USD", "date": "2026-11-04T...",
 *        "rates": { "EGP": 48.7, "EUR": 0.92 } }
 * If a real response differs, only `parse` (and maybe `buildUrl`) changes.
 *
 * The API key comes from FXRATES_API_KEY in backend/.env and is never sent to
 * the frontend (spec 6.5). It is optional here so the code also works if the
 * provider allows key-less requests.
 */
@Injectable()
export class FxRatesClient {
  constructor(
    private readonly configService: ConfigService,
    @Inject(FETCH_FN) private readonly fetchFn: FetchFn,
  ) {}

  /** Throws on ANY problem; the caller then falls back to cached rates. */
  async fetchLatest(currencies: string[]): Promise<FetchedRates> {
    const response = await this.fetchFn(this.buildUrl(currencies), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`FXRatesAPI responded with HTTP ${response.status}`);
    }
    return this.parse((await response.json()) as unknown);
  }

  buildUrl(currencies: string[]): string {
    const url = new URL(
      this.configService.get<string>('FXRATES_API_URL') || DEFAULT_FXRATES_URL,
    );
    url.searchParams.set('base', RATES_BASE);
    url.searchParams.set(
      'currencies',
      currencies.filter((code) => code !== RATES_BASE).join(','),
    );
    const apiKey = this.configService.get<string>('FXRATES_API_KEY');
    if (apiKey) {
      url.searchParams.set('api_key', apiKey);
    }
    return url.toString();
  }

  /**
   * Never trusts the response blindly: anything unexpected throws, which is
   * treated exactly like the API being down. Individual invalid rates are
   * dropped (a currency without a rate is reported when it is needed).
   */
  parse(body: unknown): FetchedRates {
    if (typeof body !== 'object' || body === null) {
      throw new Error('FXRatesAPI response is not a JSON object');
    }
    const data = body as Record<string, unknown>;
    if (data.success === false) {
      throw new Error(
        `FXRatesAPI error: ${JSON.stringify(data.description ?? data.error ?? 'unknown')}`,
      );
    }
    if (data.base !== undefined && data.base !== RATES_BASE) {
      throw new Error(`FXRatesAPI returned base ${JSON.stringify(data.base)}`);
    }
    if (typeof data.rates !== 'object' || data.rates === null) {
      throw new Error('FXRatesAPI response has no rates');
    }

    const rates: Record<string, number> = {};
    for (const [code, value] of Object.entries(data.rates)) {
      if (
        /^[A-Z]{3}$/.test(code) &&
        typeof value === 'number' &&
        Number.isFinite(value) &&
        value > 0
      ) {
        rates[code] = value;
      }
    }
    if (Object.keys(rates).length === 0) {
      throw new Error('FXRatesAPI response has no valid rates');
    }
    rates[RATES_BASE] = 1;

    return { rates, rateDate: this.parseDate(data.date) };
  }

  /** Accepts "2026-11-04" or "2026-11-04T10:00:00Z"; else today's date. */
  private parseDate(value: unknown): string {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      return value.slice(0, 10);
    }
    return new Date().toISOString().slice(0, 10);
  }
}
