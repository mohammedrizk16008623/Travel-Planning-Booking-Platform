// FLT-19 and GEN-02: the checks on one passenger, field by field, shared by
// the flat passenger form and the 3D journey's passenger card. The backend
// checks everything again; these only say early, beside each field, what is
// still wrong.
import type { FlightBookingDetail, PassengerType } from "./types";

export interface Draft {
  type: PassengerType;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  nationality: string;
  passportNumber: string;
  passportExpiry: string;
  extraBags: number;
  /** FLT-19: total kg of the extra bags, as typed */
  extraBagsWeightKg: string;
}

export type PassengerField = "firstName" | "lastName" | "dateOfBirth" | "passportNumber" | "passportExpiry" | "extraBagsWeightKg";
export type PassengerErrors = Partial<Record<PassengerField, string>>;

const NAME = /^[\p{L}][\p{L}\p{M} .'-]*$/u;

export function emptyDraft(type: PassengerType, saved?: FlightBookingDetail["passengers"][number]): Draft {
  return {
    type,
    firstName: saved?.firstName ?? "",
    lastName: saved?.lastName ?? "",
    dateOfBirth: saved?.dateOfBirth ?? "",
    nationality: saved?.nationality ?? "EG",
    passportNumber: saved?.passportNumber ?? "",
    passportExpiry: saved?.passportExpiry ?? "",
    extraBags: saved?.extraBags ?? 0,
    extraBagsWeightKg: saved?.extraBagsWeightKg ? String(saved.extraBagsWeightKg) : "",
  };
}

/** The lightest kg per bag of all the flights: each bag must pass on every flight */
export function maxKgPerBag(booking: FlightBookingDetail): number {
  return Math.min(...booking.policies.map((p) => p.baggage.maxKgPerBag));
}

/** What is wrong with each field of one passenger */
export function passengerErrors(d: Draft, booking: FlightBookingDetail): PassengerErrors {
  const international = booking.segments.some((s) => s.origin.countryCode !== s.destination.countryCode);
  const lastArrival = booking.segments[booking.segments.length - 1].arrivalLocal.date;
  const errors: PassengerErrors = {};
  if (!d.firstName.trim()) errors.firstName = "Enter the first name.";
  else if (!NAME.test(d.firstName.trim())) errors.firstName = "Use letters only.";
  if (!d.lastName.trim()) errors.lastName = "Enter the last name.";
  else if (!NAME.test(d.lastName.trim())) errors.lastName = "Use letters only.";
  if (!d.dateOfBirth) errors.dateOfBirth = "Enter the date of birth.";
  else if (d.dateOfBirth > new Date().toISOString().slice(0, 10)) errors.dateOfBirth = "The date of birth cannot be in the future.";
  if (international && !d.passportNumber) errors.passportNumber = "Needed: the trip crosses a border.";
  else if (d.passportNumber && !/^[A-Z0-9]{5,20}$/.test(d.passportNumber)) errors.passportNumber = "5 to 20 letters or digits.";
  if (d.passportNumber && !d.passportExpiry) errors.passportExpiry = "Enter the passport's expiry date.";
  else if (d.passportExpiry && d.passportExpiry <= lastArrival) errors.passportExpiry = "The passport must be valid after the trip ends.";
  if (d.type !== "infant" && d.extraBags > 0) {
    const kg = Number(d.extraBagsWeightKg);
    const limit = d.extraBags * maxKgPerBag(booking);
    if (!d.extraBagsWeightKg.trim()) errors.extraBagsWeightKg = "Enter the bags' total weight.";
    else if (!/^\d+(\.\d)?$/.test(d.extraBagsWeightKg.trim()) || kg <= 0) errors.extraBagsWeightKg = "A weight in kg, like 18 or 18.5.";
    else if (kg > limit) errors.extraBagsWeightKg = `At most ${limit} kg for ${d.extraBags === 1 ? "1 bag" : `${d.extraBags} bags`}.`;
  }
  return errors;
}

/** What is still missing from one passenger, in words (the journey's checklist) */
export function draftProblems(d: Draft, booking: FlightBookingDetail): string[] {
  return Object.values(passengerErrors(d, booking));
}

/** One passenger as POST /api/flight-bookings takes it */
export function passengerBody(d: Draft) {
  const bags = d.type === "infant" ? 0 : d.extraBags;
  return {
    type: d.type,
    firstName: d.firstName.trim(),
    lastName: d.lastName.trim(),
    dateOfBirth: d.dateOfBirth,
    nationality: d.nationality,
    ...(d.passportNumber ? { passportNumber: d.passportNumber, passportExpiry: d.passportExpiry } : {}),
    extraBags: bags,
    ...(bags > 0 ? { extraBagsWeightKg: Number(d.extraBagsWeightKg) } : {}),
  };
}
