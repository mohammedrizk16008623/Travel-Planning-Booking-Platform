import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsMongoId,
  IsNumber,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { OptionalButNotNull } from '../../itineraries/common/optional-but-not-null.decorator';
import { CABIN_CLASSES } from '../../itineraries/dto/itinerary-flights-query.dto';
import type { CabinClass } from '../../itineraries/flight-search.port';

export const FLIGHT_SEARCH_PAGE_SIZE = 10;
const SORT_FIELDS = ['price', 'duration', 'departureTime'] as const;
export type FlightSearchSort = (typeof SORT_FIELDS)[number];
const MAX_PAGE = Math.floor(Number.MAX_SAFE_INTEGER / FLIGHT_SEARCH_PAGE_SIZE);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function normalizeAirport({ value }: { value: unknown }) {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

function parseInteger({ value }: { value: unknown }) {
  return typeof value === 'string' && /^(0|[1-9]\d*)$/.test(value)
    ? Number(value)
    : value;
}

function parsePrice({ value }: { value: unknown }) {
  return typeof value === 'string' && /^(0|[1-9]\d*)(\.\d+)?$/.test(value)
    ? Number(value)
    : value;
}

export class SearchFlightsQueryDto {
  @ApiProperty({ example: 'CAI', description: 'Departure airport IATA code' })
  @Transform(normalizeAirport)
  @Matches(/^[A-Z]{3}$/)
  departureAirport!: string;

  @ApiProperty({ example: 'LHR', description: 'Arrival airport IATA code' })
  @Transform(normalizeAirport)
  @Matches(/^[A-Z]{3}$/)
  arrivalAirport!: string;

  @ApiProperty({
    example: '2027-06-15',
    description: 'Calendar date at the departure airport, YYYY-MM-DD',
  })
  @Matches(DATE_ONLY)
  @IsDateString({ strict: true })
  departureDate!: string;

  @ApiPropertyOptional({
    example: 2,
    minimum: 1,
    description: 'Simple seat count. Omit when using typed passenger counts.',
  })
  @OptionalButNotNull()
  @Transform(parseInteger)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  passengers?: number;

  @ApiPropertyOptional({
    example: 2,
    minimum: 1,
    description: 'Ages 12 and up',
  })
  @OptionalButNotNull()
  @Transform(parseInteger)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  adults?: number;

  @ApiPropertyOptional({ example: 1, minimum: 0, description: 'Ages 2 to 11' })
  @OptionalButNotNull()
  @Transform(parseInteger)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  children?: number;

  @ApiPropertyOptional({ example: 1, minimum: 0, description: 'Under age 2' })
  @OptionalButNotNull()
  @Transform(parseInteger)
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  infants?: number;

  @ApiPropertyOptional({
    example: '2027-06-20',
    description:
      'Round-trip return departure date at the original arrival airport',
  })
  @OptionalButNotNull()
  @Matches(DATE_ONLY)
  @IsDateString({ strict: true })
  returnDate?: string;

  @ApiPropertyOptional({
    description:
      'Filter by airline before pagination and include current cabin policies (FLT-27)',
  })
  @OptionalButNotNull()
  @IsMongoId()
  airlineId?: string;

  @ApiPropertyOptional({ enum: CABIN_CLASSES, example: 'Economy' })
  @OptionalButNotNull()
  @IsIn(CABIN_CLASSES)
  cabinClass?: CabinClass;

  @ApiPropertyOptional({
    example: 3000,
    minimum: 0,
    description: 'Inclusive minimum cabin fare per seat, applied to each leg',
  })
  @OptionalButNotNull()
  @Transform(parsePrice)
  @IsNumber()
  @Min(0)
  minPrice?: number;

  @ApiPropertyOptional({
    example: 5000,
    minimum: 0,
    description: 'Inclusive maximum cabin fare per seat, applied to each leg',
  })
  @OptionalButNotNull()
  @Transform(parsePrice)
  @IsNumber()
  @Min(0)
  maxPrice?: number;

  @ApiPropertyOptional({
    enum: SORT_FIELDS,
    default: 'departureTime',
    description:
      'Cheapest eligible cabin, shortest duration, or earliest departure first',
  })
  @OptionalButNotNull()
  @IsIn(SORT_FIELDS)
  sortBy?: FlightSearchSort;

  @ApiPropertyOptional({ type: Number, example: 1, default: 1, minimum: 1 })
  @Transform(parseInteger)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page = 1;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @OptionalButNotNull()
  @Transform(parseInteger)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  returnPage?: number;
}
