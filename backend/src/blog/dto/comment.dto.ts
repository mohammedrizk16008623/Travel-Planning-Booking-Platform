import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

import { trimString } from '../common/validation';
import { MAX_COMMENT_LENGTH } from '../schemas/post-comment.schema';

/** BLG-05 / BLG-07: a comment is non-empty and at most 500 characters. */
export class CommentDto {
  @ApiProperty({
    example: 'Great tips, thanks!',
    maxLength: MAX_COMMENT_LENGTH,
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'A comment cannot be empty' })
  @MaxLength(MAX_COMMENT_LENGTH, {
    message: `A comment can be at most ${MAX_COMMENT_LENGTH} characters`,
  })
  body!: string;
}
