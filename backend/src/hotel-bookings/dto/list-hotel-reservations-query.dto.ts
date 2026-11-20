import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';
import { HotelBookingStatus } from '../hotel-bookings.constants';

/** HTL-22: the hotel moderator's list of reservations for their hotel. */
export class ListHotelReservationsQueryDto {
  @ApiPropertyOptional({
    enum: HotelBookingStatus,
    description: 'Show only this status. Expired holds are hidden by default.',
  })
  @IsOptional()
  @IsIn(Object.values(HotelBookingStatus))
  status?: HotelBookingStatus;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}
