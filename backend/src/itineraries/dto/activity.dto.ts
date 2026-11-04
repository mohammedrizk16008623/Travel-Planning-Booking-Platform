import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsString,
  Length,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

import { ClearableWithNull } from '../common/clearable-with-null.decorator';
import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const toUpper = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** 24-hour "HH:mm", e.g. "09:05" or "14:30". */
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

/** ITN-10: optional cost of an activity. */
export class ActivityCostDto {
  @ApiProperty({ example: 250, minimum: 0 })
  @IsNumber({ allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 })
  @Min(0)
  amount!: number;

  @ApiProperty({
    example: 'EGP',
    description: 'Currency code from the seeded countries list',
  })
  @Transform(toUpper)
  @IsString()
  @Length(3, 3)
  currency!: string;
}

/** ITN-10: add an activity to a day. */
export class CreateActivityDto {
  @ApiProperty({ example: 'Visit the Egyptian Museum', maxLength: 100 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @ApiPropertyOptional({ example: 'Book tickets online', maxLength: 2000 })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ example: '14:30', description: '24-hour HH:mm' })
  @OptionalButNotNull()
  @Matches(TIME_PATTERN, { message: 'time must be HH:mm (24-hour)' })
  time?: string;

  @ApiPropertyOptional({ type: ActivityCostDto })
  @OptionalButNotNull()
  @IsObject({ message: 'cost must be an object' })
  @ValidateNested()
  @Type(() => ActivityCostDto)
  cost?: ActivityCostDto;
}

/**
 * ITN-10: edit an activity. Omitted fields are unchanged.
 * `time: null` / `cost: null` remove the time / cost;
 * `description: ""` clears the description.
 */
export class UpdateActivityDto {
  @ApiPropertyOptional({ example: 'Egyptian Museum', maxLength: 100 })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  @ApiPropertyOptional({ example: '', maxLength: 2000 })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({
    example: '10:00',
    nullable: true,
    description: 'HH:mm, or null to remove the time',
  })
  @ClearableWithNull()
  @Matches(TIME_PATTERN, { message: 'time must be HH:mm (24-hour)' })
  time?: string | null;

  @ApiPropertyOptional({
    type: ActivityCostDto,
    nullable: true,
    description: 'The cost, or null to remove it',
  })
  @ClearableWithNull()
  @IsObject({ message: 'cost must be an object' })
  @ValidateNested()
  @Type(() => ActivityCostDto)
  cost?: ActivityCostDto | null;
}
