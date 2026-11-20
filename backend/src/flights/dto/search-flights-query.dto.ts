import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsDateString, IsInt, Matches, Max, Min } from 'class-validator';

export const FLIGHT_SEARCH_PAGE_SIZE = 10;

function normalizeAirport({ value }: { value: unknown }) {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

function parsePositiveInteger({ value }: { value: unknown }) {
  return typeof value === 'string' && /^[1-9]\d*$/.test(value)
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
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  departureDate!: string;

  @ApiProperty({ example: 2, minimum: 1 })
  @Transform(parsePositiveInteger)
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  passengers!: number;

  @ApiPropertyOptional({ example: 1, default: 1, minimum: 1 })
  @Transform(parsePositiveInteger)
  @IsInt()
  @Min(1)
  @Max(Math.floor(Number.MAX_SAFE_INTEGER / FLIGHT_SEARCH_PAGE_SIZE))
  page = 1;
}
