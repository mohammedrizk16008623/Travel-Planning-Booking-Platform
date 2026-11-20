import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Min } from 'class-validator';

/** HTL-20: "My reservations" are grouped as Upcoming, Past and Cancelled. */
export class ListHotelBookingsQueryDto {
  @ApiPropertyOptional({
    enum: ['upcoming', 'past', 'cancelled'],
    default: 'upcoming',
  })
  @IsOptional()
  @IsIn(['upcoming', 'past', 'cancelled'])
  group?: 'upcoming' | 'past' | 'cancelled';

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}
