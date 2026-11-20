import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Today at 00:00:00.000Z (all dates in this module are UTC midnight). */
export function startOfTodayUTC(now: Date = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

/** Parses 'YYYY-MM-DD' to UTC midnight and rejects impossible dates. */
export function parseDateOnly(value: string, field: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException(`${field} is not a valid date (YYYY-MM-DD).`);
  }
  return date;
}

/** HTL-18: check-out after check-in, check-in not in the past. */
export function parseStay(checkInStr: string, checkOutStr: string) {
  const checkIn = parseDateOnly(checkInStr, 'checkIn');
  const checkOut = parseDateOnly(checkOutStr, 'checkOut');

  if (checkOut <= checkIn) {
    throw new BadRequestException(
      'Check-out date must be after check-in date.',
    );
  }
  if (checkIn < startOfTodayUTC()) {
    throw new BadRequestException('Check-in date cannot be in the past.');
  }

  const nights = Math.round((checkOut.getTime() - checkIn.getTime()) / DAY_MS);
  return { checkIn, checkOut, nights };
}

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function toObjectId(id: string, label: string): Types.ObjectId {
  if (!Types.ObjectId.isValid(id)) {
    throw new BadRequestException(`Invalid ${label}.`);
  }
  return new Types.ObjectId(id);
}
