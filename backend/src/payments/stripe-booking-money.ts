
import { ConflictException } from '@nestjs/common';

/**
 * Currencies explicitly supported by the application's
 * current booking-price representation.
 *
 * Extend only after verifying the pricing representation
 * and Stripe rules for the additional currency.
 */
const MINOR_UNIT_FACTORS: Readonly<Record<string, number>> = {
  USD: 100,
  EUR: 100,
  GBP: 100,
  EGP: 100,
  AED: 100,
  SAR: 100,
  CAD: 100,
  AUD: 100,
  JPY: 1,
};

export function normalizeBookingCurrency(
  value: string | null | undefined,
): string {
  const currency = value?.trim().toUpperCase();

  if (!currency || !(currency in MINOR_UNIT_FACTORS)) {
    throw new ConflictException(
      'Booking currency is not configured or supported',
    );
  }

  return currency;
}

/**
 * Convert a server-stored price to Stripe's integer amount.
 * Never accept a client-provided amount.
 */
export function toStripeMinorUnits(
  amount: number,
  currencyValue: string,
): number {
  const currency = normalizeBookingCurrency(currencyValue);
  const factor = MINOR_UNIT_FACTORS[currency];

  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ConflictException('Invalid booking price');
  }

  const scaled = amount * factor;
  const rounded = Math.round(scaled);

  if (
    !Number.isSafeInteger(rounded) ||
    rounded <= 0 ||
    Math.abs(scaled - rounded) > 0.000001
  ) {
    throw new ConflictException(
      'Booking price cannot be represented in minor units',
    );
  }

  return rounded;
}
