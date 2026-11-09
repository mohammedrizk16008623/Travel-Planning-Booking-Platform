import { ApiProperty } from '@nestjs/swagger';
import {
  IsString,
  Matches,
  IsArray,
  ValidateNested,
  IsInt,
  Min,
  Max,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CancellationTierDto {
  @ApiProperty({
    example: 7,
    minimum: 0,
    description:
      'Days before check-in threshold (integer >= 0, unique per hotel)',
  })
  @IsInt()
  @Min(0)
  daysBeforeCheckIn: number;

  @ApiProperty({
    example: 100,
    minimum: 0,
    maximum: 100,
    description: 'Refund percentage (0 to 100)',
  })
  @IsInt()
  @Min(0)
  @Max(100)
  refundPercentage: number;
}

export class UpdateHotelPolicyDto {
  @ApiProperty({
    example: '14:00',
    description: 'Standard check-in time in HH:mm format (HTL-09)',
  })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, {
    message: 'checkInTime must be in 24-hour HH:mm format (e.g. 14:00)',
  })
  checkInTime: string;

  @ApiProperty({
    example: '11:00',
    description: 'Standard check-out time in HH:mm format (HTL-09)',
  })
  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, {
    message: 'checkOutTime must be in 24-hour HH:mm format (e.g. 11:00)',
  })
  checkOutTime: string;

  // @ValidateNested + @Type tell NestJS to validate every object inside the array using CancellationTierDto
  @ApiProperty({
    type: [CancellationTierDto],
    example: [
      { daysBeforeCheckIn: 7, refundPercentage: 100 },
      { daysBeforeCheckIn: 2, refundPercentage: 50 },
      { daysBeforeCheckIn: 0, refundPercentage: 0 },
    ],
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CancellationTierDto)
  cancellationTiers: CancellationTierDto[];
}
