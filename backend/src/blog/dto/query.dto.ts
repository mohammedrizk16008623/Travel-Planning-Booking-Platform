import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

import {
  MAX_PAGE,
  OptionalButNotNull,
  normalizeTag,
  trimString,
} from '../common/validation';
import { MAX_TAG_LENGTH, PostStatus } from '../schemas/post.schema';

/** GEN-05: page number for a 10-per-page list. */
export class PageQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  page: number = 1;
}

export enum PostSort {
  /** Newest published first. */
  NEWEST = 'newest',
  /** Oldest published first. */
  OLDEST = 'oldest',
  /** BLG-09: likes + comments, highest first; newest breaks ties. */
  POPULAR = 'popular',
}

/** BLG-02 / BLG-09: browse, filter by tag and search published posts. */
export class ListPostsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    example: 'cairo',
    description:
      'BLG-09: keyword matched against the title, the tags or the author name',
  })
  @OptionalButNotNull()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({
    example: 'food',
    description: 'BLG-02: filter by tag',
  })
  @OptionalButNotNull()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? normalizeTag(value) : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TAG_LENGTH)
  tag?: string;

  @ApiPropertyOptional({
    enum: PostSort,
    description:
      'Default: "popular" when q is given (BLG-09: likes + comments, newest first on ties), otherwise "newest".',
  })
  @OptionalButNotNull()
  @IsEnum(PostSort)
  sort?: PostSort;
}

/** BLG-03: my posts, optionally only drafts or only published. */
export class MyPostsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: PostStatus })
  @OptionalButNotNull()
  @IsEnum(PostStatus)
  status?: PostStatus;
}

/** BLG-02: the post page shows its comments 10 at a time (GEN-05). */
export class PostDetailQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  commentsPage: number = 1;
}

/** BLG-12: the author page lists posts and itineraries 10 at a time. */
export class AuthorQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  postsPage: number = 1;

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: MAX_PAGE })
  @OptionalButNotNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE)
  itinerariesPage: number = 1;
}
