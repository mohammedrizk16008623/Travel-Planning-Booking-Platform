import { ConfigService } from '@nestjs/config';

import { FetchFn, FxRatesClient } from './fxrates-client';

function configWith(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const GOOD_BODY = {
  success: true,
  base: 'USD',
  date: '2026-11-04T12:00:00.000Z',
  rates: { EGP: 48.7, EUR: 0.92, JPY: 151.3 },
};

describe('FxRatesClient (the only code that knows FXRatesAPI’s format)', () => {
  let fetchFn: jest.Mock<ReturnType<FetchFn>, Parameters<FetchFn>>;

  beforeEach(() => {
    fetchFn = jest.fn<ReturnType<FetchFn>, Parameters<FetchFn>>(() =>
      Promise.resolve(jsonResponse(GOOD_BODY)),
    );
  });

  const client = (env: Record<string, string | undefined> = {}) =>
    new FxRatesClient(configWith(env), fetchFn);

  const requestedUrl = () => {
    const input = fetchFn.mock.calls[0][0];
    return new URL(input instanceof Request ? input.url : input);
  };

  it('requests USD-based rates for the supported currencies', async () => {
    await client().fetchLatest(['AED', 'EGP', 'USD']);

    const url = requestedUrl();
    expect(url.origin + url.pathname).toBe('https://api.fxratesapi.com/latest');
    expect(url.searchParams.get('base')).toBe('USD');
    expect(url.searchParams.get('currencies')).toBe('AED,EGP');
  });

  it('sends the API key only when one is configured', async () => {
    await client({ FXRATES_API_KEY: 'secret-key' }).fetchLatest(['EGP']);
    expect(requestedUrl().searchParams.get('api_key')).toBe('secret-key');

    fetchFn.mockClear();
    await client().fetchLatest(['EGP']);
    expect(requestedUrl().searchParams.has('api_key')).toBe(false);
  });

  it('uses FXRATES_API_URL when configured', async () => {
    await client({
      FXRATES_API_URL: 'http://localhost:9999/rates',
    }).fetchLatest(['EGP']);
    expect(requestedUrl().host).toBe('localhost:9999');
  });

  it('parses rates and the rate date (USD added as 1)', async () => {
    await expect(client().fetchLatest(['EGP'])).resolves.toEqual({
      rates: { EGP: 48.7, EUR: 0.92, JPY: 151.3, USD: 1 },
      rateDate: '2026-11-04',
    });
  });

  it('drops individual invalid rates but keeps the valid ones', () => {
    const parsed = client().parse({
      ...GOOD_BODY,
      rates: { EGP: 48.7, EUR: -1, JPY: 'abc', bad: 3, SAR: 0 },
    });
    expect(parsed.rates).toEqual({ EGP: 48.7, USD: 1 });
  });

  it.each([
    ['not an object', 'oops'],
    ['success: false', { success: false, description: 'Invalid API key' }],
    ['another base currency', { ...GOOD_BODY, base: 'EUR' }],
    ['no rates', { success: true, base: 'USD' }],
    ['no valid rates', { ...GOOD_BODY, rates: { EGP: -5 } }],
  ])('treats a response with %s as a failure', (_label, body) => {
    expect(() => client().parse(body)).toThrow();
  });

  it('treats an HTTP error status as a failure', async () => {
    fetchFn.mockResolvedValue(jsonResponse({ error: 'rate limit' }, 429));
    await expect(client().fetchLatest(['EGP'])).rejects.toThrow('HTTP 429');
  });

  it('passes a timeout signal so a slow API cannot hang the request', async () => {
    await client().fetchLatest(['EGP']);
    const init = fetchFn.mock.calls[0][1];
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('never puts the API key in its error messages', async () => {
    fetchFn.mockResolvedValue(jsonResponse({}, 500));
    const error = await client({ FXRATES_API_KEY: 'secret-key' })
      .fetchLatest(['EGP'])
      .catch((e: unknown) => e as Error);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain('HTTP 500');
    expect((error as Error).message).not.toContain('secret-key');
  });
});
