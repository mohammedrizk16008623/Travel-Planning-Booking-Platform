import { Types } from 'mongoose';

import { CabinClass } from '../flight-bookings.constants';
import type {
  AirportInfo,
  FlightCatalogPort,
  FlightForBooking,
} from '../flight-catalog.port';

/**
 * Test helper (used only by *.spec.ts files, never by application code).
 * Flights as the flights module's adapter would return them.
 */

export const CAI: AirportInfo = {
  iata: 'CAI',
  name: 'Cairo International Airport',
  city: 'Cairo',
  countryCode: 'EG',
  timeZone: 'Africa/Cairo',
};
export const HRG: AirportInfo = {
  iata: 'HRG',
  name: 'Hurghada International Airport',
  city: 'Hurghada',
  countryCode: 'EG',
  timeZone: 'Africa/Cairo',
};
export const DXB: AirportInfo = {
  iata: 'DXB',
  name: 'Dubai International Airport',
  city: 'Dubai',
  countryCode: 'AE',
  timeZone: 'Asia/Dubai',
};

export const AIRLINE_ID = new Types.ObjectId().toString();
/** The airline moderator assigned to AIRLINE_ID. */
export const AIRLINE_MODERATOR_ID = new Types.ObjectId().toString();

const HOUR = 60 * 60 * 1000;

export function flight(
  overrides: Partial<FlightForBooking> & { departsInHours?: number } = {},
): FlightForBooking {
  const { departsInHours = 24 * 30, ...rest } = overrides;
  const departureTime = new Date(Date.now() + departsInHours * HOUR);
  return {
    id: new Types.ObjectId().toString(),
    airline: {
      id: AIRLINE_ID,
      name: 'Nile Air',
      code: 'NP',
      moderatorId: AIRLINE_MODERATOR_ID,
    },
    flightNumber: 'NP101',
    origin: CAI,
    destination: DXB,
    departureTime,
    arrivalTime: new Date(departureTime.getTime() + 3.5 * HOUR),
    bookable: true,
    status: 'Scheduled',
    currency: 'EGP',
    cabins: [
      {
        cabinClass: CabinClass.ECONOMY,
        capacity: 5,
        fares: { adult: 5000, child: 3750, infant: 500 },
        baggage: {
          includedBags: 1,
          maxKgPerBag: 23,
          extraBagPrice: 800,
          maxExtraBags: 2,
        },
      },
      {
        cabinClass: CabinClass.BUSINESS,
        capacity: 2,
        fares: { adult: 15000, child: 12000, infant: 1500 },
        baggage: {
          includedBags: 2,
          maxKgPerBag: 32,
          extraBagPrice: 0,
          maxExtraBags: 1,
        },
      },
    ],
    cancellationTiers: [
      { hoursBeforeDeparture: 168, refundPercentage: 80 },
      { hoursBeforeDeparture: 24, refundPercentage: 50 },
    ],
    ...rest,
  };
}

/** An in-memory catalog the tests fill with flights. */
export function fakeCatalog() {
  const flights = new Map<string, FlightForBooking>();
  const markFlightCancelled = jest.fn((id: string) => {
    const f = flights.get(id);
    if (f) flights.set(id, { ...f, status: 'Cancelled', bookable: false });
    return Promise.resolve();
  });
  const port: FlightCatalogPort = {
    airlinesActive: () => Promise.resolve(true),
    findFlightForBooking: jest.fn((id: string) =>
      Promise.resolve(flights.get(id) ?? null),
    ),
    markFlightCancelled,
  };
  return {
    port,
    markFlightCancelled,
    add(f: FlightForBooking) {
      flights.set(f.id, f);
      return f;
    },
    reset() {
      flights.clear();
    },
  };
}
