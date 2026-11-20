import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsMongoId,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

import { CabinClass, MAX_PASSENGERS } from '../flight-bookings.constants';

export class HoldSegmentDto {
  @ApiProperty({ description: 'Flight id from the flight search' })
  @IsMongoId()
  flightId!: string;

  @ApiProperty({ enum: CabinClass, example: CabinClass.ECONOMY })
  @IsEnum(CabinClass)
  cabinClass!: CabinClass;
}

export class PassengerCountsDto {
  @ApiProperty({ minimum: 1, maximum: MAX_PASSENGERS, example: 2 })
  @IsInt()
  @Min(1)
  @Max(MAX_PASSENGERS)
  adults!: number;

  @ApiProperty({ minimum: 0, maximum: MAX_PASSENGERS, example: 1 })
  @IsInt()
  @Min(0)
  @Max(MAX_PASSENGERS)
  children!: number;

  @ApiProperty({
    minimum: 0,
    maximum: MAX_PASSENGERS,
    example: 0,
    description: 'Under 2, on an adult lap; at most one per adult',
  })
  @IsInt()
  @Min(0)
  @Max(MAX_PASSENGERS)
  infants!: number;
}

/** FLT-22: hold seats on one flight (one-way) or two (round trip). */
export class CreateFlightHoldDto {
  @ApiProperty({
    type: [HoldSegmentDto],
    minItems: 1,
    maxItems: 2,
    description:
      'Outbound flight, then the return flight for a round trip. Each flight has its own cabin class.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2)
  @ValidateNested({ each: true })
  @Type(() => HoldSegmentDto)
  segments!: HoldSegmentDto[];

  @ApiProperty({ type: PassengerCountsDto })
  @ValidateNested()
  @Type(() => PassengerCountsDto)
  passengers!: PassengerCountsDto;
}
