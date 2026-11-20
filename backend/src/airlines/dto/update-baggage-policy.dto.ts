import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNumber, IsPositive, Max, Min } from 'class-validator';

export class UpdateBaggagePolicyDto {
  @ApiProperty({
    example: 450,
    minimum: 0,
    exclusiveMinimum: true,
    description: 'Price of one extra bag in the platform currency',
  })
  @IsNumber()
  @IsPositive()
  extraBagPrice!: number;

  @ApiProperty({
    example: 2,
    minimum: 0,
    description: 'Maximum number of extra bags per passenger',
  })
  @IsInt()
  @Min(0)
  @Max(Number.MAX_SAFE_INTEGER)
  maxExtraBagsPerPassenger!: number;
}
