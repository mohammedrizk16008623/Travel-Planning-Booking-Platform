import { ServiceUnavailableException } from '@nestjs/common';

/**
 * Money arithmetic for the budget summary (ITN-14, ITN-18).
 *
 * Plain decimal numbers drift (0.1 + 0.2 = 0.30000000000000004), and
 * rounding every total separately can make the parts differ from the whole
 * by 0.01. So each amount is converted and rounded ONCE, to a whole number of
 * the target currency's smallest unit (cents; whole yen for JPY), and every
 * total is a sum of those whole numbers. Categories, days and city groups
 * therefore always add up exactly to the grand total.
 */

/** Rates relative to USD: 1 USD = rates[code] units of `code`. */
export type UsdRates = Record<string, number>;

/** Decimal places of a currency (2 for EGP/EUR/..., 0 for JPY). */
export function currencyDecimals(code: string): number {
  return (
    new Intl.NumberFormat('en', {
      style: 'currency',
      currency: code,
    }).resolvedOptions().maximumFractionDigits ?? 2
  );
}

/** Whole number of the smallest unit -> normal amount (e.g. 1234 -> 12.34). */
export function fromMinorUnits(minor: number, currency: string): number {
  const decimals = currencyDecimals(currency);
  return Number((minor / 10 ** decimals).toFixed(decimals));
}

/**
 * How many units of `to` one unit of `from` is worth, via USD.
 * Throws 503 when a needed rate is missing (spec 6.5: handle unavailable
 * exchange rates).
 */
export function crossRate(from: string, to: string, rates: UsdRates): number {
  if (from === to) {
    return 1;
  }
  const [fromRate, toRate] = usdRatesOrThrow(from, to, rates);
  return toRate / fromRate;
}

/** The USD rates of both currencies, or 503 naming the missing ones. */
function usdRatesOrThrow(
  from: string,
  to: string,
  rates: UsdRates,
): [number, number] {
  const fromRate = from === 'USD' ? 1 : rates[from];
  const toRate = to === 'USD' ? 1 : rates[to];
  const missing = [!fromRate ? from : null, !toRate ? to : null].filter(
    (code): code is string => code !== null,
  );
  if (missing.length > 0) {
    throw new ServiceUnavailableException(
      `No exchange rate available for ${missing.join(', ')}. Try again later.`,
    );
  }
  return [fromRate, toRate];
}

/**
 * Rates are turned into whole numbers of ten-billionths (0.5 ->
 * 5,000,000,000). Real exchange rates have far fewer than 10 decimals, so
 * this keeps their exact decimal value.
 */
const RATE_SCALE = 10_000_000_000;

function scaledRate(rate: number): bigint {
  return BigInt(Math.round(rate * RATE_SCALE));
}

/**
 * Converts `amount` of `from` into `to` and rounds ONCE, half up, to a whole
 * number of `to`'s smallest unit. `rates` may be null only when from === to.
 *
 * Decimal-safe: the calculation uses only whole numbers (BigInt), never
 * floating point. With ordinary numbers, 0.29 * 0.5 * 100 is
 * 14.499999999999998 and would round to 14 instead of 15.
 *   amount   -> exact hundredths (amounts have at most 2 decimals): 0.29 -> 29
 *   rates    -> exact ten-billionths
 *   minor    = hundredths * toRate * 10^decimals / (100 * fromRate)
 *   half up  = floor((2 * numerator + denominator) / (2 * denominator))
 */
export function convertToMinorUnits(
  amount: number,
  from: string,
  to: string,
  rates: UsdRates | null,
): number {
  const hundredths = BigInt(Math.round(amount * 100));
  const targetUnits = 10n ** BigInt(currencyDecimals(to));

  let numerator = hundredths * targetUnits;
  let denominator = 100n;
  if (from !== to) {
    const [fromRate, toRate] = usdRatesOrThrow(from, to, rates ?? {});
    numerator *= scaledRate(toRate);
    denominator *= scaledRate(fromRate);
  }
  // Amounts are never negative (validated), so this is round-half-up.
  return Number((2n * numerator + denominator) / (2n * denominator));
}
