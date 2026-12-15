import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';

export const HOTEL_BOOKING_GROUPS = [
  'upcoming',
  'pending',
  'past',
  'cancelled',
] as const;
export type HotelBookingGroup = (typeof HOTEL_BOOKING_GROUPS)[number];

/**
 * HTL-20: "My reservations" are grouped as Upcoming, Past and Cancelled, with
 * the unpaid ones in a group of their own, the same as flight bookings.
 */
export class ListHotelBookingsQueryDto {
  @ApiPropertyOptional({
    enum: HOTEL_BOOKING_GROUPS,
    default: 'upcoming',
    description:
      'upcoming = Confirmed, pending = not paid (Pending Payment, then Expired), past = Completed, cancelled = Cancelled',
  })
  @IsOptional()
  @IsIn(HOTEL_BOOKING_GROUPS)
  group?: HotelBookingGroup;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}
