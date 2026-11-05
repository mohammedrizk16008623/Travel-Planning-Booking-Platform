import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

import {
  OptionalButNotNull,
  normalizeTags,
  trimString,
} from '../common/validation';
import {
  MAX_BODY_LENGTH,
  MAX_POST_TAGS,
  MAX_TAG_LENGTH,
  MAX_TITLE_LENGTH,
  PostStatus,
} from '../schemas/post.schema';

/** BLG-01: create a post (title and body required). */
export class CreatePostDto {
  @ApiProperty({ example: 'Three days in Cairo', maxLength: MAX_TITLE_LENGTH })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'title is required' })
  @MaxLength(MAX_TITLE_LENGTH)
  title!: string;

  @ApiProperty({
    example: 'We started at the Giza Pyramids...',
    maxLength: MAX_BODY_LENGTH,
  })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'body is required' })
  @MaxLength(MAX_BODY_LENGTH)
  body!: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['egypt', 'food'],
    description: `BLG-08: up to ${MAX_POST_TAGS} tags, max ${MAX_TAG_LENGTH} characters each. Stored lower-case; duplicates are removed.`,
  })
  @OptionalButNotNull()
  @Transform(normalizeTags)
  @IsArray()
  @ArrayMaxSize(MAX_POST_TAGS, {
    message: `A post can have at most ${MAX_POST_TAGS} tags`,
  })
  @IsString({ each: true })
  @IsNotEmpty({ each: true, message: 'Tags cannot be empty' })
  @MaxLength(MAX_TAG_LENGTH, {
    each: true,
    message: `Each tag can be at most ${MAX_TAG_LENGTH} characters`,
  })
  tags?: string[];

  @ApiPropertyOptional({
    enum: PostStatus,
    default: PostStatus.DRAFT,
    description: 'Save as draft or publish now. Defaults to draft.',
  })
  @OptionalButNotNull()
  @IsEnum(PostStatus)
  status?: PostStatus;
}

/**
 * BLG-04 / BLG-08: edit a post. Omitted fields stay unchanged.
 * Switching status back to draft removes the post from public pages.
 */
export class UpdatePostDto {
  @ApiPropertyOptional({ maxLength: MAX_TITLE_LENGTH })
  @OptionalButNotNull()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'title cannot be empty' })
  @MaxLength(MAX_TITLE_LENGTH)
  title?: string;

  @ApiPropertyOptional({ maxLength: MAX_BODY_LENGTH })
  @OptionalButNotNull()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'body cannot be empty' })
  @MaxLength(MAX_BODY_LENGTH)
  body?: string;

  @ApiPropertyOptional({
    type: [String],
    description: `Replaces all tags. [] removes them. Max ${MAX_POST_TAGS}.`,
  })
  @OptionalButNotNull()
  @Transform(normalizeTags)
  @IsArray()
  @ArrayMaxSize(MAX_POST_TAGS, {
    message: `A post can have at most ${MAX_POST_TAGS} tags`,
  })
  @IsString({ each: true })
  @IsNotEmpty({ each: true, message: 'Tags cannot be empty' })
  @MaxLength(MAX_TAG_LENGTH, {
    each: true,
    message: `Each tag can be at most ${MAX_TAG_LENGTH} characters`,
  })
  tags?: string[];

  @ApiPropertyOptional({ enum: PostStatus })
  @OptionalButNotNull()
  @IsEnum(PostStatus)
  status?: PostStatus;
}

/** BLG-13 (optional): attach one of your itineraries, or null to detach. */
export class AttachItineraryDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: '6650f1c2a1b2c3d4e5f60718',
    description: 'Your itinerary id, or null to remove the attachment',
  })
  @IsDefined({ message: 'itineraryId is required (use null to detach)' })
  @ValidateIf((_object: object, value: unknown) => value !== null)
  @IsMongoId({ message: 'itineraryId must be a valid id' })
  itineraryId!: string | null;
}
