import { BadRequestException } from '@nestjs/common';
import { randomInt } from 'crypto';
import { isValidObjectId, Types } from 'mongoose';

import {
  ADULT_MIN_AGE,
  CHILD_MIN_AGE,
  PassengerType,
} from './flight-bookings.constants';
import type { CancellationTier } from './flight-catalog.port';

/**
 * Pure business rules for flight bookings, kept free of Nest and Mongo so
 * they can be unit-tested directly.
 */

export const HOUR_MS = 60 * 60 * 1000;

export function toObjectId(id: string, label: string): Types.ObjectId {
  if (!isValidObjectId(id)) {
    throw new BadRequestException(`Invalid ${label}`);
  }
  return new Types.ObjectId(id);
}

/** Money is kept to 2 decimals. */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** 'YYYY-MM-DD' -> UTC midnight, rejecting impossible dates like 2025-02-30. */
export function parseDateOnly(value: string, label: string): Date {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new BadRequestException(`${label} is not a valid date`);
  }
  return date;
}

/** The calendar date ('YYYY-MM-DD') of an instant in an IANA time zone. */
export function localDate(instant: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/**
 * Local wall-clock time of an instant at an airport, e.g.
 * { date: '2026-12-01', time: '23:05', utcOffset: '+02:00' }.
 */
export function localTime(instant: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'longOffset',
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  // 'GMT+02:00', or plain 'GMT' for UTC itself.
  const offset = parts.timeZoneName.replace('GMT', '') || '+00:00';
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    utcOffset: offset,
    timeZone,
  };
}

/**
 * Age in whole years on the local date of travel (a birthday on the day of
 * travel counts). Both arguments are 'YYYY-MM-DD'.
 */
export function ageOn(dateOfBirth: string, onDate: string): number {
  const [by, bm, bd] = dateOfBirth.split('-').map(Number);
  const [ty, tm, td] = onDate.split('-').map(Number);
  let age = ty - by;
  if (tm < bm || (tm === bm && td < bd)) age -= 1;
  return age;
}

export function passengerTypeForAge(age: number): PassengerType {
  if (age >= ADULT_MIN_AGE) return PassengerType.ADULT;
  if (age >= CHILD_MIN_AGE) return PassengerType.CHILD;
  return PassengerType.INFANT;
}

/**
 * FLT-26 / FLT-09: the tier with the highest threshold that does not exceed
 * the hours remaining before departure; no tier applies -> 0 %. (Same rule
 * the hotel bookings use for HTL-10.)
 */
export function refundPercentageFor(
  tiers: CancellationTier[],
  hoursBeforeDeparture: number,
): number {
  let best: CancellationTier | null = null;
  for (const tier of tiers) {
    if (
      tier.hoursBeforeDeparture <= hoursBeforeDeparture &&
      (!best || tier.hoursBeforeDeparture > best.hoursBeforeDeparture)
    ) {
      best = tier;
    }
  }
  return best ? Math.min(100, Math.max(0, best.refundPercentage)) : 0;
}

/** 6 characters, no 0/O/1/I, e.g. 'K7Q2XM'. */
const REFERENCE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateBookingReference(): string {
  let reference = '';
  for (let i = 0; i < 6; i++) {
    reference += REFERENCE_ALPHABET[randomInt(REFERENCE_ALPHABET.length)];
  }
  return reference;
}

/** 13-digit e-ticket number. */
export function generateTicketNumber(): string {
  let digits = String(randomInt(1, 10));
  for (let i = 0; i < 12; i++) digits += String(randomInt(10));
  return digits;
}

/**
 * FLT-19: why a passenger's extra bags are too heavy for one of these
 * flights (each bag at most the airline's kg per bag), or null when fine.
 */
export function extraBagsOverweight(
  extraBags: number,
  weightKg: number,
  segments: { flightNumber: string; baggage: { maxKgPerBag: number } }[],
): string | null {
  if (extraBags <= 0 || weightKg <= 0) return null;
  for (const segment of segments) {
    const limit = round2(extraBags * segment.baggage.maxKgPerBag);
    if (weightKg > limit) {
      return `${extraBags} extra bag(s) may weigh at most ${limit} kg in total on flight ${segment.flightNumber} (${segment.baggage.maxKgPerBag} kg each).`;
    }
  }
  return null;
}

/** FLT-22: why a cabin cannot take the requested passengers. */
export function seatsLeftMessage(
  left: number,
  cabinClass: string,
  flightNumber: string,
): string {
  if (left === 0) return `${cabinClass} on flight ${flightNumber} is sold out`;
  return `Only ${left} ${cabinClass} ${left === 1 ? 'seat is' : 'seats are'} left on flight ${flightNumber}`;
}
