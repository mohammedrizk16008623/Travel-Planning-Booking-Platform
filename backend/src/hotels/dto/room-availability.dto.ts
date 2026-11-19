import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsOptional, IsString } from 'class-validator';
import { AvailabilityRangeType } from '../schemas/room-availability.schema';

export class CreateRoomAvailabilityDto {
  @ApiProperty({
    example: '2026-12-01',
    description: 'Start date (ISO YYYY-MM-DD)',
  })
  @IsDateString()
  startDate: string;

  @ApiProperty({
    example: '2026-12-31',
    description: 'End date (ISO YYYY-MM-DD, must be > startDate)',
  })
  @IsDateString()
  endDate: string;
}

export class UpdateRoomAvailabilityDto {
  @ApiProperty({
    enum: AvailabilityRangeType,
    example: AvailabilityRangeType.BLOCKED,
    description:
      "BOOKABLE replaces the bookable ranges that overlap the given dates with this one, keeping the room's other ranges (HTL-05). BLOCKED blocks the given dates (HTL-06).",
  })
  @IsEnum(AvailabilityRangeType)
  type: AvailabilityRangeType;

  @ApiProperty({ example: '2026-12-10' })
  @IsDateString()
  startDate: string;

  @ApiProperty({ example: '2026-12-15' })
  @IsDateString()
  endDate: string;

  @ApiPropertyOptional({ example: 'Plumbing maintenance' })
  @IsOptional()
  @IsString()
  reason?: string;
}
