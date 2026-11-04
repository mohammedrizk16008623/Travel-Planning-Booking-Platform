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
  return toRate / fromRate;
}

/**
 * Converts `amount` of `from` into `to` and rounds once, to a whole number
 * of `to`'s smallest unit. `rates` may be null only when from === to.
 */
export function convertToMinorUnits(
  amount: number,
  from: string,
  to: string,
  rates: UsdRates | null,
): number {
  const rate = from === to ? 1 : crossRate(from, to, rates ?? {});
  return Math.round(amount * rate * 10 ** currencyDecimals(to));
}
