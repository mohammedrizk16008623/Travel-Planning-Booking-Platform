import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsOptional, Min } from 'class-validator';

import { FlightBookingStatus } from '../flight-bookings.constants';

/** FLT-29 list query. Page size is fixed at 10 (GEN-05). */
export class ListFlightBookingsForAirlineQueryDto {
  @ApiPropertyOptional({
    enum: FlightBookingStatus,
    description:
      'Only bookings in this status. By default every booking except expired holds.',
  })
  @IsOptional()
  @IsEnum(FlightBookingStatus)
  status?: FlightBookingStatus;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}
