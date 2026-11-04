import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsNumber, IsString, Length, Max, Min } from 'class-validator';

/**
 * Upper bound for a single amount. Far above any real trip cost; it keeps
 * totals well inside the range where numbers are exact (see the budget
 * summary, which sums amounts as whole minor units).
 */
export const MAX_AMOUNT = 1_000_000_000;

/**
 * ITN-14: a non-negative money amount with at most 2 decimals.
 * Shared by activity costs, budget entries and transport costs so the rule is
 * defined once.
 */
export function IsMoneyAmount(): PropertyDecorator {
  return applyDecorators(
    IsNumber(
      { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 },
      { message: 'amount must be a number with at most 2 decimals' },
    ),
    Min(0),
    Max(MAX_AMOUNT),
  );
}

/**
 * A 3-letter currency code, upper-cased. Whether it is SUPPORTED (in the
 * seeded countries list) is checked by the service against the database.
 */
export function IsCurrencyCode(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim().toUpperCase() : value,
    ),
    IsString(),
    Length(3, 3, { message: 'currency must be a 3-letter code' }),
  );
}
