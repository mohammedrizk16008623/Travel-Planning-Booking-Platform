import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';

import { Airline } from '../airlines/schemas/airline.schema';
import { effectiveFlightStatus } from '../flights/flight-status';
import { Flight, FlightStatus } from '../flights/schemas/flight.schema';
import { PLATFORM_CURRENCY } from '../itineraries/common/platform-currency';
import {
  ITINERARY_AIRPORT_MODEL,
  ITINERARY_CITY_MODEL,
  RefAirport,
  RefCity,
} from '../itineraries/schemas/reference-data.schema';
import { CabinClass } from './flight-bookings.constants';
import type {
  AirportInfo,
  FlightCatalogPort,
  FlightForBooking,
} from './flight-catalog.port';

/**
 * Infants fly on an adult's lap for 10% of the cabin price; children pay the
 * adult price. Same rule as flight search (FLT-12, flight-search-passengers.ts),
 * so the price a user saw in search is the price they are asked to pay.
 */
export const INFANT_FARE_SHARE = 0.1;

/**
 * FLIGHT_CATALOG_PORT over the team's real flights, airlines and airports
 * (FLT-01 .. FLT-05, FLT-08). Also maintains seat counters, cancels
 * flights and coordinates confirmation with airline deactivation.
 */
@Injectable()
export class FlightsCatalogAdapter implements FlightCatalogPort {
  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
    @InjectModel(Airline.name) private readonly airlines: Model<Airline>,
    @InjectModel(ITINERARY_AIRPORT_MODEL)
    private readonly airports: Model<RefAirport>,
    @InjectModel(ITINERARY_CITY_MODEL)
    private readonly cities: Model<RefCity>,
  ) {}

  async airlinesActive(airlineIds: string[], session?: ClientSession) {
    const ids = [...new Set(airlineIds)];
    if (!ids.length) return false;
    const filter = { _id: { $in: ids }, isActive: true };
    if (!session)
      return (await this.airlines.countDocuments(filter)) === ids.length;

    // MongoDB snapshot reads alone can race an admin edit. Write the
    // version in the confirmation transaction without changing profile dates.
    const result = await this.airlines.updateMany(
      filter,
      { $inc: { __v: 1 } },
      { session, timestamps: false },
    );
    return result.matchedCount === ids.length;
  }

  async findFlightForBooking(
    flightId: string,
  ): Promise<FlightForBooking | null> {
    if (!Types.ObjectId.isValid(flightId)) return null;
    const flight = await this.flights.findById(flightId).lean().exec();
    if (!flight) return null;

    const [airline, origin, destination] = await Promise.all([
      this.airlines.findById(flight.airlineId).lean().exec(),
      this.airport(flight.departureAirport),
      this.airport(flight.arrivalAirport),
    ]);
    if (!airline) return null;

    const policy = airline.baggagePolicy;
    const status = effectiveFlightStatus(
      flight.status,
      flight.departureTimeUtc,
    );
    return {
      id: flight._id.toString(),
      airline: {
        id: airline._id.toString(),
        name: airline.name,
        code: airline.code,
        moderatorId: airline.moderatorId?.toString() ?? null,
      },
      flightNumber: flight.flightNumber,
      origin,
      destination,
      departureTime: flight.departureTimeUtc,
      arrivalTime: flight.arrivalTimeUtc,
      // ACC-15: a deactivated airline's flights cannot be booked.
      bookable: status === FlightStatus.SCHEDULED && airline.isActive !== false,
      status,
      // PAY-04: one platform currency for every price.
      currency: PLATFORM_CURRENCY,
      cabins: (flight.cabins ?? []).map((cabin) => ({
        cabinClass: cabin.cabinClass as CabinClass,
        capacity: cabin.totalSeats,
        fares: {
          adult: cabin.price,
          child: cabin.price,
          infant: cabin.price * INFANT_FARE_SHARE,
        },
        baggage: {
          includedBags: cabin.freeBaggageAllowance,
          maxKgPerBag: cabin.maxWeightPerBagKg,
          // FLT-08: no baggage policy means no extra bags can be bought.
          extraBagPrice: policy?.extraBagPrice ?? 0,
          maxExtraBags: policy?.maxExtraBagsPerPassenger ?? 0,
        },
      })),
      // Snapshots use hours so bookings created with the existing shape
      // retain their agreed thresholds.
      cancellationTiers: (airline.cancellationPolicy?.tiers ?? []).map(
        ({ daysBeforeDeparture, refundPercentage }) => ({
          hoursBeforeDeparture: daysBeforeDeparture * 24,
          refundPercentage,
        }),
      ),
    };
  }

  async markFlightCancelled(flightId: string): Promise<void> {
    if (!Types.ObjectId.isValid(flightId)) return;
    const result = await this.flights
      .updateOne(
        {
          _id: flightId,
          status: FlightStatus.SCHEDULED,
          departureTimeUtc: { $gt: new Date() },
        },
        { $set: { status: FlightStatus.CANCELLED } },
      )
      .exec();
    if (
      result.matchedCount === 0 &&
      !(await this.flights.exists({
        _id: flightId,
        status: FlightStatus.CANCELLED,
      }))
    ) {
      throw new ConflictException(
        'Only scheduled flights before departure can be cancelled.',
      );
    }
  }

  /**
   * Writes the seat counters of one cabin, counted from the bookings by the
   * caller, inside the caller's transaction. Refuses (409) if the cabin no
   * longer has that many seats, e.g. the airline lowered its capacity
   * after the user saw the flight.
   */
  async syncSeatCounters(
    flightId: string,
    cabinClass: CabinClass,
    counts: { bookedSeats: number; heldSeats: number },
    session?: ClientSession,
    mustDepartAfter?: Date,
  ): Promise<void> {
    const used = counts.bookedSeats + counts.heldSeats;
    const result = await this.flights
      .updateOne(
        {
          _id: new Types.ObjectId(flightId),
          ...(mustDepartAfter && {
            status: FlightStatus.SCHEDULED,
            departureTimeUtc: { $gt: mustDepartAfter },
          }),
          cabins: {
            $elemMatch: { cabinClass, totalSeats: { $gte: used } },
          },
        },
        {
          $set: {
            'cabins.$.bookedSeats': counts.bookedSeats,
            'cabins.$.heldSeats': counts.heldSeats,
            // Stays true once set, even after cancellations and expiry.
            ...(used > 0 ? { hasBookings: true } : {}),
          },
        },
        { session },
      )
      .exec();
    if (result.matchedCount === 0) {
      if (mustDepartAfter) {
        const stillScheduled = await this.flights
          .exists({
            _id: flightId,
            status: FlightStatus.SCHEDULED,
            departureTimeUtc: { $gt: mustDepartAfter },
          })
          .session(session ?? null);
        if (!stillScheduled) {
          throw new ConflictException(
            'This flight was cancelled or departs before the booking could be completed.',
          );
        }
      }
      const exists = await this.flights
        .exists({ _id: flightId, 'cabins.cabinClass': cabinClass })
        .session(session ?? null);
      // A flight or cabin deleted meanwhile has no counters to keep.
      if (exists) {
        throw new ConflictException(
          `Not enough ${cabinClass} seats left on this flight.`,
        );
      }
    }
  }

  private async airport(iata: string): Promise<AirportInfo> {
    const airport = await this.airports
      .findOne({ iata_code: iata })
      .lean()
      .exec();
    if (!airport) {
      // Flights are only created for seeded airports (FLT-02).
      return { iata, name: iata, countryCode: '', timeZone: 'UTC' };
    }
    const city = airport.city_id
      ? await this.cities.findOne({ city_id: airport.city_id }).lean().exec()
      : null;
    return {
      iata,
      name: airport.name,
      ...(city?.name ? { city: city.name } : {}),
      countryCode: airport.country_code,
      timeZone: airport.time_zone,
    };
  }
}
