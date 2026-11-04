import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsString,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';
import { MAX_ITINERARY_DAYS } from '../schemas/itinerary.schema';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** ITN-21: search public itineraries. Page size is fixed at 10 (GEN-05). */
export class PublicSearchQueryDto {
  @ApiPropertyOptional({
    example: 'paris',
    description: 'Keyword matched against the title, a country or a city',
  })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ example: 'FR', description: 'Country code filter' })
  @OptionalButNotNull()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @Length(2, 2)
  country?: string;

  @ApiPropertyOptional({ example: 'paris', description: 'city_id filter' })
  @OptionalButNotNull()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  city?: string;

  @ApiPropertyOptional({ example: 3, minimum: 0, maximum: 60 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_ITINERARY_DAYS)
  minDays?: number;

  @ApiPropertyOptional({ example: 10, minimum: 0, maximum: 60 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(MAX_ITINERARY_DAYS)
  maxDays?: number;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}
