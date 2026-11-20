import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidationOptions,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * Optional, but `null` is NOT accepted: an omitted field is skipped, while
 * `null` is validated and rejected with 400 (IsOptional would let null
 * through, and a null rating then crashed the save with a 500).
 */
const OptionalButNotNull = (options?: ValidationOptions) =>
  ValidateIf((_object: object, value: unknown) => value !== undefined, options);

/** HTL-23: one rating (1-5) and an optional review text (max 1000 chars). */
export class CreateReviewDto {
  @ApiProperty({ minimum: 1, maximum: 5, example: 4 })
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @ApiPropertyOptional({
    maxLength: 1000,
    example: 'Clean rooms, great staff.',
  })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  comment?: string;
}

/** HTL-23: edit your own review. Send an empty comment to remove the text. */
export class UpdateReviewDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 5, example: 5 })
  @OptionalButNotNull()
  @IsInt()
  @Min(1)
  @Max(5)
  rating?: number;

  @ApiPropertyOptional({ maxLength: 1000 })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  comment?: string;
}
