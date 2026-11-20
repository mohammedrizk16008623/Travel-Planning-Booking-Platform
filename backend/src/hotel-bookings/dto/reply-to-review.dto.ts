
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';

/**
 * HTL-26: A hotel moderator replies to a guest review.
 */
export class ReplyToReviewDto {
  @ApiProperty({
    description: 'Hotel moderator reply to the review',
    example:
      'Thank you for your feedback. We hope to welcome you again!',
    minLength: 1,
    maxLength: 1000,
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.trim()
      : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reply!: string;
}
