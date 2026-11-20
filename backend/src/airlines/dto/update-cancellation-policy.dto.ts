import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsInt,
  IsNumber,
  IsObject,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class CancellationTierDto {
  @ApiProperty({
    example: 7,
    minimum: 0,
    description: 'Minimum number of days remaining before departure',
  })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  daysBeforeDeparture!: number;

  @ApiProperty({ example: 80, minimum: 0, maximum: 100 })
  @IsNumber()
  @Min(0)
  @Max(100)
  refundPercentage!: number;
}

export class UpdateCancellationPolicyDto {
  @ApiProperty({
    type: [CancellationTierDto],
    description:
      'Each day threshold must be unique. An empty list clears the policy.',
  })
  @IsArray()
  @IsObject({ each: true })
  @ArrayUnique(
    (tier: CancellationTierDto | undefined | null) => tier?.daysBeforeDeparture,
    {
      message: 'Cancellation tiers must have unique daysBeforeDeparture values',
    },
  )
  @ValidateNested({ each: true })
  @Type(() => CancellationTierDto)
  tiers!: CancellationTierDto[];
}
