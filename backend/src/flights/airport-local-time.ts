import { BadRequestException } from '@nestjs/common';

export const LOCAL_DATE_TIME =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2})?(Z|[+-]\d{2}:\d{2})?$/;

const DAY_MS = 24 * 60 * 60 * 1000;

function localTimeAt(
  timestamp: number,
  formatter: Intl.DateTimeFormat,
): string {
  const parts = Object.fromEntries(
    formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]),
  );
  return `${parts.year.padStart(4, '0')}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

export function airportLocalTimeFormatter(timeZone: string) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    calendar: 'iso8601',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  return (timestamp: number): string => localTimeAt(timestamp, formatter);
}

/** Resolve an airport's wall-clock time without relying on the server's time zone. */
export function airportLocalTimeToUtc(
  value: string,
  timeZone: string,
  field: string,
): Date {
  const match = LOCAL_DATE_TIME.exec(value);
  if (!match) throw new BadRequestException(`${field} has an invalid format`);

  const [, dateAndMinute, seconds = ':00', explicitOffset] = match;
  const wallTime = dateAndMinute + seconds;
  const nominalTime = new Date(`${wallTime}Z`);
  if (
    !Number.isFinite(nominalTime.getTime()) ||
    nominalTime.toISOString().slice(0, 19) !== wallTime
  ) {
    throw new BadRequestException(`${field} is not a valid date and time`);
  }

  const formatLocalTime = airportLocalTimeFormatter(timeZone);

  if (explicitOffset) {
    const instant = new Date(wallTime + explicitOffset);
    if (
      !Number.isFinite(instant.getTime()) ||
      formatLocalTime(instant.getTime()) !== wallTime
    ) {
      throw new BadRequestException(
        `${field} has an offset that does not match ${timeZone}`,
      );
    }
    return instant;
  }

  // Around a clock change, sample the offsets on both sides and round-trip
  // each candidate. A skipped time has no match and a repeated time has two.
  const nominal = nominalTime.getTime();
  const offsets = new Set(
    [nominal - DAY_MS, nominal, nominal + DAY_MS].map(
      (sample) => Date.parse(`${formatLocalTime(sample)}Z`) - sample,
    ),
  );
  const matches = [...offsets]
    .map((offset) => nominal - offset)
    .filter(
      (instant) =>
        Number.isFinite(instant) && formatLocalTime(instant) === wallTime,
    );

  if (matches.length === 0) {
    throw new BadRequestException(`${field} does not exist in ${timeZone}`);
  }
  if (matches.length > 1) {
    throw new BadRequestException(
      `${field} occurs twice in ${timeZone}. Specify its UTC offset.`,
    );
  }
  return new Date(matches[0]);
}
