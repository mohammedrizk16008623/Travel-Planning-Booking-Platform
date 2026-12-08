
/**
 * GEN-02 — Frontend validation for ITN-01.
 * Mirrors the constraints in CreateItineraryDto.
 * Backend validation remains authoritative.
 */

export interface ItineraryValues {
  title: string;
  countries: string[];
  startDate: string;
}

export type ItineraryField = keyof ItineraryValues;

export type ItineraryErrors = Partial<
  Record<ItineraryField, string>
>;

function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  return (
    !Number.isNaN(date.getTime()) &&
    date.toISOString().slice(0, 10) === value
  );
}

export function validateItinerary(
  values: ItineraryValues,
): ItineraryErrors {
  const errors: ItineraryErrors = {};

  const title = values.title.trim();

  if (!title) {
    errors.title = "Give the trip a title.";
  } else if (title.length > 100) {
    errors.title = "Use at most 100 characters.";
  }

  if (values.countries.length === 0) {
    errors.countries = "Pick at least one country.";
  } else if (values.countries.length > 50) {
    errors.countries = "Select at most 50 countries.";
  } else if (
    values.countries.some(
      (code) => !/^[A-Z]{2}$/.test(code),
    ) ||
    new Set(values.countries).size !==
      values.countries.length
  ) {
    errors.countries =
      "Select valid, non-duplicate country codes.";
  }

  if (!values.startDate) {
    errors.startDate = "Pick a start date.";
  } else if (!validDate(values.startDate)) {
    errors.startDate = "Enter a valid date.";
  }

  return errors;
}
