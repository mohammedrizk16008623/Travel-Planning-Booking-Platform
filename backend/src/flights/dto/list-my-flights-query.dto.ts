import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, Min } from 'class-validator';

import { OptionalButNotNull } from '../../itineraries/common/optional-but-not-null.decorator';

export const MY_FLIGHTS_WHEN = ['upcoming', 'past'] as const;
export type MyFlightsWhen = (typeof MY_FLIGHTS_WHEN)[number];

/** GET /api/flights/mine. Page size is fixed at 10 (GEN-05). */
export class ListMyFlightsQueryDto {
  @ApiPropertyOptional({
    enum: MY_FLIGHTS_WHEN,
    default: 'upcoming',
    description:
      'upcoming: departing later, soonest first; past: already departed, latest first',
  })
  @OptionalButNotNull()
  @IsIn(MY_FLIGHTS_WHEN)
  when?: MyFlightsWhen;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}
