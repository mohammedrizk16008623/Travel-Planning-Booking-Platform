import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, Min } from 'class-validator';

import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';
import { ItineraryVisibility } from '../schemas/itinerary.schema';

/** ITN-03 list query. Page size is fixed at 10 (GEN-05). */
export class ListItinerariesQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ enum: ItineraryVisibility })
  @OptionalButNotNull()
  @IsEnum(ItineraryVisibility)
  visibility?: ItineraryVisibility;
}
