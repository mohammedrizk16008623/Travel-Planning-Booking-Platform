import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsMongoId, Min } from 'class-validator';

import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';

/**
 * ITN-25: pick a city group (by any of its days) and enter a guest count and
 * number of rooms. The dates come from the group, not from the user.
 */
export class ItineraryHotelsQueryDto {
  @ApiProperty({
    example: '6728f0c2a1b2c3d4e5f60718',
    description: 'Any day of the city group to find hotels for',
  })
  @IsMongoId()
  dayId!: string;

  @ApiProperty({ example: 2, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  guests!: number;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rooms: number = 1;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}
