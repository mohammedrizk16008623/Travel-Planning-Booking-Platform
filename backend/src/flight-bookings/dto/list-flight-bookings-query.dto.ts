import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';

export const BOOKING_GROUPS = [
  'upcoming',
  'pending',
  'past',
  'cancelled',
] as const;
export type BookingGroup = (typeof BOOKING_GROUPS)[number];

/** FLT-25 list query. Page size is fixed at 10 (GEN-05). */
export class ListFlightBookingsQueryDto {
  @ApiPropertyOptional({
    enum: BOOKING_GROUPS,
    default: 'upcoming',
    description:
      'upcoming = Confirmed, pending = not paid (Pending Payment, then Expired), past = Completed, cancelled = Cancelled',
  })
  @IsOptional()
  @IsIn(BOOKING_GROUPS)
  group: BookingGroup = 'upcoming';

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = 1;
}
