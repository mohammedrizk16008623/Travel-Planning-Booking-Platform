import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  Equals,
  IsBoolean,
  IsEnum,
  IsMongoId,
  IsOptional,
} from 'class-validator';

import { CabinClass } from '../flight-bookings.constants';

export enum ChangeLeg {
  OUTBOUND = 'outbound',
  RETURN = 'return',
}

/**
 * FLT-27 (optional): move one flight of a Confirmed booking to another
 * flight on the same route.
 */
export class ChangeFlightDto {
  @ApiPropertyOptional({
    enum: ChangeLeg,
    default: ChangeLeg.OUTBOUND,
    description: 'Which flight of the booking to change',
  })
  @IsOptional()
  @IsEnum(ChangeLeg)
  leg: ChangeLeg = ChangeLeg.OUTBOUND;

  @ApiProperty({
    description:
      'Flight id from the flight search: same departure and arrival airports as the flight it replaces',
  })
  @IsMongoId()
  newFlightId!: string;

  @ApiPropertyOptional({
    enum: CabinClass,
    description: 'Cabin on the new flight; defaults to the current cabin',
  })
  @IsOptional()
  @IsEnum(CabinClass)
  cabinClass?: CabinClass;

  @ApiProperty({
    example: true,
    description:
      "Must be true: the new flight's baggage and cancellation policies were accepted",
  })
  @IsBoolean()
  @Equals(true, { message: 'The airline policies must be accepted' })
  acceptPolicies!: boolean;
}
