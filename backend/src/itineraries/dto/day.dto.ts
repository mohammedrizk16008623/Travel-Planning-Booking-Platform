import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimLower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

export const MAX_DAY_NOTES_LENGTH = 1000;

/** ITN-05: add a day to an itinerary. */
export class AddDayDto {
  @ApiProperty({
    example: 'cairo',
    description: 'city_id from the seeded cities list (ITN-09: required)',
  })
  @Transform(trimLower)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  cityId!: string;

  @ApiPropertyOptional({ example: 'Arrive and rest', maxLength: 1000 })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @MaxLength(MAX_DAY_NOTES_LENGTH)
  notes?: string;

  @ApiPropertyOptional({
    example: 1,
    minimum: 1,
    description:
      '1-based position to insert at (1 = first day). Defaults to the end.',
  })
  @OptionalButNotNull()
  @IsInt()
  @Min(1)
  position?: number;
}

/** ITN-05: edit a day's city and/or notes. */
export class UpdateDayDto {
  @ApiPropertyOptional({ example: 'paris' })
  @OptionalButNotNull()
  @Transform(trimLower)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  cityId?: string;

  @ApiPropertyOptional({
    example: 'Museum day',
    maxLength: 1000,
    description: 'An empty string clears the notes',
  })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @MaxLength(MAX_DAY_NOTES_LENGTH)
  notes?: string;
}

/** ITN-08: move one day to a new position. */
export class ReorderDayDto {
  @ApiProperty({ example: '6728f0c2a1b2c3d4e5f60718' })
  @IsMongoId()
  dayId!: string;

  @ApiProperty({ example: 1, minimum: 1, description: '1-based new position' })
  @IsInt()
  @Min(1)
  newPosition!: number;
}
