import {
  BadRequestException,
  ConflictException,
  Injectable,
  PipeTransform,
} from '@nestjs/common';
import { ValidateIf, ValidationOptions } from 'class-validator';
import { Error as MongooseError } from 'mongoose';

import { MAX_TAG_LENGTH } from '../schemas/post.schema';

/** Rejects malformed ids with 400 (shared with the itineraries module). */
export { ParseObjectIdPipe } from '../../itineraries/common/parse-object-id.pipe';

/** GEN-05: every list is paginated with 10 rows per page. */
export const PAGE_SIZE = 10;

/**
 * Highest page number accepted. Without a limit, a page like 1e300 passes
 * @IsInt but gives MongoDB a skip it cannot represent (500 instead of 400).
 */
export const MAX_PAGE = 100_000;

export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function toPage<T>(items: T[], page: number, total: number): Page<T> {
  return {
    items,
    page,
    pageSize: PAGE_SIZE,
    total,
    totalPages: Math.ceil(total / PAGE_SIZE),
  };
}

/**
 * The field may be omitted, but if it is sent it must be valid, and `null`
 * is NOT treated as "omitted" (class-validator's @IsOptional() would let
 * `{"title": null}` skip every rule).
 */
export function OptionalButNotNull(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return ValidateIf(
    (_object: object, value: unknown) => value !== undefined,
    validationOptions,
  );
}

/** Trims strings; leaves anything else for the validators to reject. */
export const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/**
 * BLG-08: one canonical form per tag, so "Paris", " paris " and "#Paris"
 * are the same tag and tag links always match: no leading '#', inner
 * whitespace collapsed to one space, lower-case.
 */
export function normalizeTag(value: string): string {
  return value
    .trim()
    .replace(/^#+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Normalises a tag list and removes duplicates, keeping the first order. */
export function normalizeTags({ value }: { value: unknown }): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  const result: unknown[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') {
      result.push(item); // left for @IsString to reject
      continue;
    }
    const tag = normalizeTag(item);
    if (!seen.has(tag)) {
      seen.add(tag);
      result.push(tag);
    }
  }
  return result;
}

/** Validates the :tag path parameter of GET /api/tags/:tag/posts. */
@Injectable()
export class ParseTagPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    const tag = normalizeTag(value ?? '');
    if (tag.length === 0 || tag.length > MAX_TAG_LENGTH) {
      throw new BadRequestException(
        `A tag must be 1 to ${MAX_TAG_LENGTH} characters`,
      );
    }
    return tag;
  }
}

/** Case-insensitive "contains" match; the keyword is treated as plain text. */
export function containsPattern(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
}

/** Duplicate-key error from MongoDB (a unique index was violated). */
export function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

/** Turns Mongoose's optimistic-concurrency error into a 409. */
export function rethrowVersionConflict(error: unknown): never {
  if (error instanceof MongooseError.VersionError) {
    throw new ConflictException(
      'The post was changed by another request. Reload it and try again.',
    );
  }
  throw error;
}
