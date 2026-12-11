import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsDateString, IsIn, IsInt, Matches, Min } from 'class-validator';

import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';
import type { CabinClass } from '../flight-search.port';

export const TRIP_TYPES = ['one-way', 'round-trip'] as const;
export type TripType = (typeof TRIP_TYPES)[number];

export const CABIN_CLASSES: CabinClass[] = [
  'Economy',
  'Premium Economy',
  'Business',
  'First',
];

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * ITN-26: flights from a chosen origin airport to the city of day 1.
 * Dates default to the itinerary's first and last day; passenger counts and
 * cabin are passed on to the flight search, which owns their rules.
 */
export class ItineraryFlightsQueryDto {
  @ApiProperty({ example: 'CAI', description: 'IATA code of the origin' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @Matches(/^[A-Z]{3}$/, { message: 'origin must be a 3-letter IATA code' })
  origin!: string;

  @ApiPropertyOptional({ enum: TRIP_TYPES, default: 'round-trip' })
  @OptionalButNotNull()
  @IsIn(TRIP_TYPES)
  tripType: TripType = 'round-trip';

  @ApiPropertyOptional({
    example: '2027-03-01',
    description: "Defaults to the itinerary's start date",
  })
  @OptionalButNotNull()
  @Matches(DATE_ONLY, { message: 'departureDate must be YYYY-MM-DD' })
  @IsDateString({ strict: true })
  departureDate?: string;

  @ApiPropertyOptional({
    example: '2027-03-05',
    description: "Round trip only. Defaults to the last day's date",
  })
  @OptionalButNotNull()
  @Matches(DATE_ONLY, { message: 'returnDate must be YYYY-MM-DD' })
  @IsDateString({ strict: true })
  returnDate?: string;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  adults: number = 1;

  @ApiPropertyOptional({ example: 0, default: 0, minimum: 0 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  children: number = 0;

  @ApiPropertyOptional({ example: 0, default: 0, minimum: 0 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  infants: number = 0;

  @ApiPropertyOptional({ enum: CABIN_CLASSES })
  @OptionalButNotNull()
  @IsIn(CABIN_CLASSES)
  cabin?: CabinClass;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({
    example: 1,
    default: 1,
    minimum: 1,
    description: 'Page of the return flights on a round trip (FLT-12)',
  })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  returnPage: number = 1;
}
