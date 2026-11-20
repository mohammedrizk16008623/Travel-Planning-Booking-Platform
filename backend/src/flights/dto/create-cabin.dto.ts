import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsInt, IsNumber, IsPositive, Max, Min } from 'class-validator';
import { CABIN_CLASSES } from '../../itineraries/dto/itinerary-flights-query.dto';
import type { CabinClass } from '../../itineraries/flight-search.port';

export class CreateCabinDto {
  @ApiProperty({ enum: CABIN_CLASSES, example: 'Economy' })
  @IsIn(CABIN_CLASSES)
  cabinClass!: CabinClass;

  @ApiProperty({ example: 120, minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  totalSeats!: number;

  @ApiProperty({
    example: 4500,
    minimum: 0,
    exclusiveMinimum: true,
    description: 'Cabin fare in EGP (PAY-04)',
  })
  @IsNumber()
  @IsPositive()
  price!: number;

  @ApiProperty({ example: 1, minimum: 0, description: 'Number of free bags' })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  freeBaggageAllowance!: number;

  @ApiProperty({ example: 23, minimum: 0, exclusiveMinimum: true })
  @IsNumber()
  @IsPositive()
  maxWeightPerBagKg!: number;
}
