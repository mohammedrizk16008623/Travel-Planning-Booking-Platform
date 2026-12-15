import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsISO31661Alpha2,
  IsMongoId,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { MAX_PASSENGERS, PassengerType } from '../flight-bookings.constants';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;
const upper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** Letters (any script), spaces, hyphens, apostrophes and dots. */
const NAME = /^[\p{L}][\p{L}\p{M} .'-]*$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class PassengerDetailsDto {
  @ApiProperty({ enum: PassengerType, example: PassengerType.ADULT })
  @IsEnum(PassengerType)
  type!: PassengerType;

  @ApiProperty({ example: 'Amr', maxLength: 50 })
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  @Matches(NAME, { message: 'firstName must contain letters only' })
  firstName!: string;

  @ApiProperty({ example: 'Hassan', maxLength: 50 })
  @Transform(trim)
  @IsString()
  @MaxLength(50)
  @Matches(NAME, { message: 'lastName must contain letters only' })
  lastName!: string;

  @ApiProperty({ example: '2001-04-17', description: 'YYYY-MM-DD' })
  @IsString()
  @Matches(DATE, { message: 'dateOfBirth must be YYYY-MM-DD' })
  dateOfBirth!: string;

  @ApiProperty({ example: 'EG', description: 'ISO 3166-1 alpha-2' })
  @Transform(upper)
  @IsISO31661Alpha2()
  nationality!: string;

  @ApiPropertyOptional({
    example: 'A12345678',
    description:
      'Required (FLT-19): the passport number, or a national ID number inside one country',
  })
  @IsOptional()
  @Transform(upper)
  @IsString()
  @Matches(/^[A-Z0-9]{5,20}$/, {
    message: 'passportNumber must be 5 to 20 letters or digits',
  })
  passportNumber?: string;

  @ApiPropertyOptional({
    example: '2031-01-01',
    description: 'YYYY-MM-DD; required when the trip crosses a border',
  })
  @IsOptional()
  @IsString()
  @Matches(DATE, { message: 'passportExpiry must be YYYY-MM-DD' })
  passportExpiry?: string;

  @ApiPropertyOptional({
    default: 0,
    minimum: 0,
    description:
      'FLT-21: extra checked bags on every flight of the booking (not for infants)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10)
  extraBags: number = 0;

  @ApiPropertyOptional({
    minimum: 0,
    example: 18.5,
    description:
      "FLT-19: total weight in kg of this passenger's extra bags, at most extraBags times the airline's kg per bag on every flight",
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(500)
  extraBagsWeightKg?: number;
}

/**
 * FLT-19 + FLT-21: passenger and baggage details for a held booking, and
 * acceptance of the airline's baggage and cancellation policies. May be sent
 * again (replacing the previous details) while the hold is active.
 */
export class SubmitFlightBookingDto {
  @ApiProperty({ description: 'Id returned by POST /api/flight-bookings/hold' })
  @IsMongoId()
  bookingId!: string;

  @ApiProperty({
    type: [PassengerDetailsDto],
    description: 'Exactly the passenger counts that were held',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_PASSENGERS * 2)
  @ValidateNested({ each: true })
  @Type(() => PassengerDetailsDto)
  passengers!: PassengerDetailsDto[];

  @ApiProperty({
    example: true,
    description:
      'Must be true: the baggage and cancellation policies shown in the hold were accepted',
  })
  @IsBoolean()
  @Equals(true, { message: 'The airline policies must be accepted' })
  acceptPolicies!: boolean;
}
