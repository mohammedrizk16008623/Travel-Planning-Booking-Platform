import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { MAX_PASSENGERS } from '../flight-bookings.constants';
import { SEAT_LABEL } from '../seat-map';
import { ChangeLeg } from './change-flight.dto';

const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** FLT-28: which flight of the booking (outbound or return). */
export class SeatMapQueryDto {
  @ApiPropertyOptional({
    enum: ChangeLeg,
    default: ChangeLeg.OUTBOUND,
    description: 'Which flight of the booking',
  })
  @IsOptional()
  @IsEnum(ChangeLeg)
  leg: ChangeLeg = ChangeLeg.OUTBOUND;
}

export class SeatChoiceDto {
  @ApiProperty({
    example: 0,
    minimum: 0,
    maximum: MAX_PASSENGERS - 1,
    description:
      'Position of the passenger in the booking (0 = first); infants sit on a lap and cannot have a seat',
  })
  @IsInt()
  @Min(0)
  @Max(MAX_PASSENGERS - 1)
  passengerIndex!: number;

  @ApiProperty({
    example: '12A',
    description: 'Row and letter from the seat map (GET .../seats)',
  })
  @Transform(upper)
  @IsString()
  @Matches(SEAT_LABEL, { message: 'seat must look like 12A' })
  seat!: string;
}

/**
 * FLT-28 (optional): pick seats on one flight. Passengers not listed keep
 * the seat they have.
 */
export class SelectSeatsDto extends SeatMapQueryDto {
  @ApiProperty({
    type: [SeatChoiceDto],
    example: [
      { passengerIndex: 0, seat: '12A' },
      { passengerIndex: 1, seat: '12B' },
    ],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_PASSENGERS)
  @ValidateNested({ each: true })
  @Type(() => SeatChoiceDto)
  seats!: SeatChoiceDto[];
}
