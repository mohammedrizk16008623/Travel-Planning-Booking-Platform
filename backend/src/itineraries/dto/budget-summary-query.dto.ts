import { ApiPropertyOptional } from '@nestjs/swagger';

import { IsCurrencyCode } from '../common/money.decorators';
import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';

/** ITN-18: optional display currency; defaults to the user's preference. */
export class BudgetSummaryQueryDto {
  @ApiPropertyOptional({
    example: 'EUR',
    description:
      "Supported currency to show totals in. Defaults to the user's preferred currency.",
  })
  @OptionalButNotNull()
  @IsCurrencyCode()
  currency?: string;
}
