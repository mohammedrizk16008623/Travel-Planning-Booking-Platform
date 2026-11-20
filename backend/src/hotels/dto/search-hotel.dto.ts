import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsIn,
  Matches,
  Max,
  Min,
} from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class SearchHotelsQueryDto {
  @ApiPropertyOptional({
    example: 'cairo',
    description: 'Filter by cityId (e.g. cairo, dubai)',
  })
  @IsOptional()
  @IsString()
  cityId?: string;

  @ApiPropertyOptional({
    example: 'EG',
    description: 'Filter by 2-letter countryCode (e.g. EG, AE)',
  })
  @IsOptional()
  @IsString()
  countryCode?: string;

  @ApiProperty({
    example: '2026-12-01',
    description: 'Check-in date (YYYY-MM-DD, not in the past)',
  })
  @Matches(DATE_ONLY, { message: 'must be a date (YYYY-MM-DD)' })
  checkIn: string;

  @ApiProperty({
    example: '2026-12-05',
    description: 'Check-out date (YYYY-MM-DD, must be after checkIn)',
  })
  @Matches(DATE_ONLY, { message: 'must be a date (YYYY-MM-DD)' })
  checkOut: string;

  @ApiProperty({
    example: 2,
    minimum: 1,
    description: 'Total number of guests',
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  guests: number;

  @ApiPropertyOptional({
    example: 1,
    default: 1,
    minimum: 1,
    description: 'Number of rooms needed (default 1)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  rooms?: number = 1;

  // HTL-12 Filters
  @ApiPropertyOptional({
    example: 50,
    description: 'Minimum price per night (inclusive)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({
    example: 300,
    description: 'Maximum price per night (inclusive)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({
    example: 4,
    minimum: 1,
    maximum: 5,
    description:
      'Minimum average rating (1-5). Excludes unrated hotels when set (HTL-12).',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(5)
  minRating?: number;

  // HTL-12 Sorting
  @ApiPropertyOptional({ enum: ['price', 'rating'], example: 'price' })
  @IsOptional()
  @IsIn(['price', 'rating'])
  sortBy?: 'price' | 'rating';

  @ApiPropertyOptional({ enum: ['asc', 'desc'], default: 'asc' })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  sortOrder?: 'asc' | 'desc' = 'asc';

  // GEN-05 Pagination (page size = 10)
  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;
}
