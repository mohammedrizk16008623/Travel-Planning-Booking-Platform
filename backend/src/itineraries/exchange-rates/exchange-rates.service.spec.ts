import { ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';

import { ReferenceDataService } from '../reference-data.service';
import { mockQuery } from '../testing/mock-query';
import { ExchangeRate } from './exchange-rate.schema';
import { ExchangeRatesService } from './exchange-rates.service';
import { FxRatesClient } from './fxrates-client';

const NOW = new Date('2026-11-04T15:00:00.000Z');
const FRESH = { rates: { USD: 1, EGP: 49 }, rateDate: '2026-11-04' };

function cachedDoc(fetchedAt: Date) {
  return {
    base: 'USD',
    rates: { USD: 1, EGP: 48 },
    rateDate: fetchedAt.toISOString().slice(0, 10),
    fetchedAt,
  };
}

describe('ExchangeRatesService (ITN-18: once per day, cached, fallback)', () => {
  let service: ExchangeRatesService;
  const exchangeRateModel = { findOne: jest.fn(), updateOne: jest.fn() };
  const client = { fetchLatest: jest.fn() };
  const referenceData = {
    supportedCurrencies: jest.fn(() => Promise.resolve(['EGP', 'USD'])),
  };

  beforeEach(async () => {
    jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] });
    jest.clearAllMocks();
    const moduleRef = await Test.createTestingModule({
      providers: [
        ExchangeRatesService,
        { provide: `${ExchangeRate.name}Model`, useValue: exchangeRateModel },
        { provide: FxRatesClient, useValue: client },
        { provide: ReferenceDataService, useValue: referenceData },
      ],
    }).compile();
    service = moduleRef.get(ExchangeRatesService);
    exchangeRateModel.updateOne.mockReturnValue(mockQuery({}));
    client.fetchLatest.mockResolvedValue(FRESH);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('uses rates fetched earlier today without calling the API', async () => {
    exchangeRateModel.findOne.mockReturnValue(
      mockQuery(cachedDoc(new Date('2026-11-04T01:00:00.000Z'))),
    );

    const result = await service.getRates();

    expect(client.fetchLatest).not.toHaveBeenCalled();
    expect(result).toMatchObject({ rates: { EGP: 48 }, stale: false });
  });

  it("fetches when the cache is from yesterday, and saves today's rates", async () => {
    exchangeRateModel.findOne.mockReturnValue(
      mockQuery(cachedDoc(new Date('2026-11-03T23:59:00.000Z'))),
    );

    const result = await service.getRates();

    expect(client.fetchLatest).toHaveBeenCalledWith(['EGP', 'USD']);
    expect(result).toMatchObject({
      rates: { EGP: 49 },
      rateDate: '2026-11-04',
      stale: false,
    });
    const [filter, update, options] = exchangeRateModel.updateOne.mock
      .calls[0] as [object, { $set: { fetchedAt: Date } }, object];
    expect(filter).toEqual({ base: 'USD' });
    expect(update.$set.fetchedAt).toEqual(NOW);
    expect(options).toEqual({ upsert: true });
  });

  it('fetches when there is no cache at all', async () => {
    exchangeRateModel.findOne.mockReturnValue(mockQuery(null));
    await expect(service.getRates()).resolves.toMatchObject({ stale: false });
    expect(client.fetchLatest).toHaveBeenCalledTimes(1);
  });

  it('API down: falls back to the last cached rates, marked stale', async () => {
    exchangeRateModel.findOne.mockReturnValue(
      mockQuery(cachedDoc(new Date('2026-11-01T10:00:00.000Z'))),
    );
    client.fetchLatest.mockRejectedValue(new Error('timeout'));

    const result = await service.getRates();

    expect(result).toMatchObject({
      rates: { EGP: 48 },
      rateDate: '2026-11-01',
      stale: true,
    });
    expect(exchangeRateModel.updateOne).not.toHaveBeenCalled();
  });

  it('API down and nothing cached: 503', async () => {
    exchangeRateModel.findOne.mockReturnValue(mockQuery(null));
    client.fetchLatest.mockRejectedValue(new Error('ENOTFOUND'));

    await expect(service.getRates()).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });

  it('a failure to SAVE the cache does not fail the request', async () => {
    exchangeRateModel.findOne.mockReturnValue(mockQuery(null));
    exchangeRateModel.updateOne.mockReturnValue({
      exec: () => Promise.reject(new Error('E11000 duplicate key')),
    });

    await expect(service.getRates()).resolves.toMatchObject({
      rates: { EGP: 49 },
      stale: false,
    });
  });

  it('simultaneous requests on a new day share ONE API call', async () => {
    exchangeRateModel.findOne.mockReturnValue(mockQuery(null));
    let release!: (value: typeof FRESH) => void;
    client.fetchLatest.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      }),
    );

    const requests = [
      service.getRates(),
      service.getRates(),
      service.getRates(),
    ];
    // Let all three reach the point of fetching before the API answers.
    await new Promise((resolve) => setImmediate(resolve));
    release(FRESH);
    const results = await Promise.all(requests);

    expect(client.fetchLatest).toHaveBeenCalledTimes(1);
    expect(results.every((r) => r.rates.EGP === 49)).toBe(true);
  });

  it('after a shared call finishes, a later day fetches again', async () => {
    exchangeRateModel.findOne.mockReturnValue(mockQuery(null));
    await service.getRates();
    await service.getRates();
    // Cache mock still returns nothing, so each call is a new refresh; the
    // in-flight promise must not be kept forever.
    expect(client.fetchLatest).toHaveBeenCalledTimes(2);
  });
});
