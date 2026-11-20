import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types, mongo } from 'mongoose';
import { ITINERARY_AIRPORT_MODEL } from '../itineraries/schemas/reference-data.schema';
import type { RefAirport } from '../itineraries/schemas/reference-data.schema';
import {
  airportLocalTimeFormatter,
  airportLocalTimeToUtc,
} from './airport-local-time';
import type { CreateCabinDto } from './dto/create-cabin.dto';
import type { CreateFlightDto } from './dto/create-flight.dto';
import {
  FLIGHT_SEARCH_PAGE_SIZE,
  type SearchFlightsQueryDto,
} from './dto/search-flights-query.dto';
import type { UpdateCabinDto } from './dto/update-cabin.dto';
import {
  estimateCabinFare,
  searchPassengers,
  type SearchPassengers,
} from './flight-search-passengers';
import {
  flightSearchBoundsPipeline,
  flightSearchPipeline,
  type FlightSearchBounds,
  type FlightSearchLeg,
  type FlightSearchPage,
} from './flight-search.pipeline';
import type { CabinInventory } from './schemas/cabin-inventory.schema';
import { Flight, FlightStatus } from './schemas/flight.schema';

interface AirlineAssignment {
  _id: Types.ObjectId;
  moderatorId: Types.ObjectId;
}

interface FlightDetailsAirline {
  _id: Types.ObjectId;
  code: string;
  name: string;
  logoUrl?: string | null;
  isActive: boolean;
  cancellationPolicy?: {
    tiers: { daysBeforeDeparture: number; refundPercentage: number }[];
  } | null;
}

interface FlightTimeZones {
  departureTimeZone: string;
  arrivalTimeZone: string;
}

@Injectable()
export class FlightsService implements OnModuleInit {
  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
    @InjectModel(ITINERARY_AIRPORT_MODEL)
    private readonly airports: Model<RefAirport>,
    @InjectConnection() private readonly connection: Connection,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.flights.init();
  }

  async getDetails(id: string) {
    const flight = await this.flights.findById(id).lean().exec();
    if (!flight) throw new NotFoundException('Flight not found');

    const [airline, airports] = await Promise.all([
      this.connection.collection<FlightDetailsAirline>('airlines').findOne(
        { _id: flight.airlineId },
        {
          projection: {
            code: 1,
            name: 1,
            logoUrl: 1,
            isActive: 1,
            'cancellationPolicy.tiers.daysBeforeDeparture': 1,
            'cancellationPolicy.tiers.refundPercentage': 1,
          },
        },
      ),
      this.airportReferences(flight.departureAirport, flight.arrivalAirport),
    ]);
    if (!airline)
      throw new NotFoundException('Airline not found for this flight');

    const departureAirport = airports.find(
      ({ iata_code }) => iata_code === flight.departureAirport,
    );
    const arrivalAirport = airports.find(
      ({ iata_code }) => iata_code === flight.arrivalAirport,
    );
    if (!departureAirport?.time_zone || !arrivalAirport?.time_zone) {
      throw new InternalServerErrorException(
        'Flight airport reference data is unavailable',
      );
    }

    const departureMs = flight.departureTimeUtc.getTime();
    const arrivalMs = flight.arrivalTimeUtc.getTime();
    const tiers = airline.cancellationPolicy?.tiers;
    return {
      id: flight._id.toString(),
      flightNumber: flight.flightNumber,
      status:
        flight.status === FlightStatus.SCHEDULED && departureMs <= Date.now()
          ? FlightStatus.DEPARTED
          : flight.status,
      airline: {
        id: airline._id.toString(),
        name: airline.name,
        code: airline.code,
        logoUrl: airline.logoUrl ?? null,
        isActive: airline.isActive,
      },
      departureAirport: this.airportView(departureAirport),
      arrivalAirport: this.airportView(arrivalAirport),
      departureTimeUtc: flight.departureTimeUtc,
      arrivalTimeUtc: flight.arrivalTimeUtc,
      departureTimeLocal: airportLocalTimeFormatter(departureAirport.time_zone)(
        departureMs,
      ),
      arrivalTimeLocal: airportLocalTimeFormatter(arrivalAirport.time_zone)(
        arrivalMs,
      ),
      durationMinutes: (arrivalMs - departureMs) / 60_000,
      cabins: (flight.cabins ?? []).map((cabin) => ({
        ...this.cabinView(cabin),
        availableSeats: Math.max(
          0,
          cabin.totalSeats - (cabin.bookedSeats ?? 0) - (cabin.heldSeats ?? 0),
        ),
      })),
      cancellationPolicy: Array.isArray(tiers)
        ? {
            tiers: tiers.map(({ daysBeforeDeparture, refundPercentage }) => ({
              daysBeforeDeparture,
              refundPercentage,
            })),
          }
        : null,
    };
  }

  async search(query: SearchFlightsQueryDto) {
    const passengers = searchPassengers(query);
    if (
      query.minPrice !== undefined &&
      query.maxPrice !== undefined &&
      query.minPrice > query.maxPrice
    ) {
      throw new BadRequestException('minPrice cannot exceed maxPrice');
    }
    if (query.returnPage !== undefined && query.returnDate === undefined) {
      throw new BadRequestException('Return page requires a return date');
    }

    const timeZones = await this.routeTimeZones(
      query.departureAirport,
      query.arrivalAirport,
    );
    const now = new Date(Date.now());
    const outbound: FlightSearchLeg = {
      departureAirport: query.departureAirport,
      arrivalAirport: query.arrivalAirport,
      departureDate: query.departureDate,
      passengers: passengers.seatsRequired,
      page: query.page,
      cabinClass: query.cabinClass,
      minPrice: query.minPrice,
      maxPrice: query.maxPrice,
      sortBy: query.sortBy,
    };
    if (query.returnDate !== undefined) {
      const inbound: FlightSearchLeg = {
        ...outbound,
        departureAirport: outbound.arrivalAirport,
        arrivalAirport: outbound.departureAirport,
        departureDate: query.returnDate,
        page: query.returnPage ?? 1,
      };
      return this.searchRoundTrip(
        outbound,
        inbound,
        timeZones,
        now,
        passengers,
      );
    }

    const typedPassengers =
      query.passengers === undefined ? passengers : undefined;
    const page = await this.searchLeg(
      outbound,
      timeZones,
      now,
      typedPassengers,
    );
    return typedPassengers ? { ...page, passengers: typedPassengers } : page;
  }

  private async searchRoundTrip(
    outbound: FlightSearchLeg,
    inbound: FlightSearchLeg,
    timeZones: FlightTimeZones,
    now: Date,
    passengers: SearchPassengers,
  ) {
    const [outboundBounds, inboundBounds] = await Promise.all(
      [outbound, inbound].map(async (leg) => {
        const [bounds] = await this.flights
          .aggregate<FlightSearchBounds>(flightSearchBoundsPipeline(leg, now))
          .exec();
        return bounds;
      }),
    );
    const inboundTimeZones = {
      departureTimeZone: timeZones.arrivalTimeZone,
      arrivalTimeZone: timeZones.departureTimeZone,
    };
    if (
      !outboundBounds ||
      !inboundBounds ||
      outboundBounds.earliestArrival >= inboundBounds.latestDeparture
    ) {
      return {
        tripType: 'round-trip',
        passengers,
        outbound: this.flightSearchView(undefined, outbound.page, timeZones),
        return: this.flightSearchView(
          undefined,
          inbound.page,
          inboundTimeZones,
        ),
        message: 'No compatible round-trip flights found',
      };
    }

    // Every displayed leg can pair with at least one eligible flight on
    // the other side, even if that option is on another page.
    const [outboundPage, returnPage] = await Promise.all([
      this.searchLeg(
        outbound,
        timeZones,
        now,
        passengers,
        inboundBounds.latestDeparture,
      ),
      this.searchLeg(
        inbound,
        inboundTimeZones,
        outboundBounds.earliestArrival,
        passengers,
      ),
    ]);
    return {
      tripType: 'round-trip',
      passengers,
      outbound: outboundPage,
      return: returnPage,
      ...((outboundPage.total === 0 || returnPage.total === 0) && {
        message: 'No compatible round-trip flights found',
      }),
    };
  }

  private async searchLeg(
    query: FlightSearchLeg,
    timeZones: FlightTimeZones,
    after: Date,
    passengers?: SearchPassengers,
    arriveBefore?: Date,
  ) {
    const [result] = await this.flights
      .aggregate<FlightSearchPage>(
        flightSearchPipeline(query, after, arriveBefore),
      )
      .exec();
    return this.flightSearchView(result, query.page, timeZones, passengers);
  }

  private flightSearchView(
    result: FlightSearchPage | undefined,
    page: number,
    { departureTimeZone, arrivalTimeZone }: FlightTimeZones,
    passengers?: SearchPassengers,
  ) {
    const total = result?.totals[0]?.count ?? 0;
    const formatDeparture = airportLocalTimeFormatter(departureTimeZone);
    const formatArrival = airportLocalTimeFormatter(arrivalTimeZone);
    const items = (result?.items ?? []).map((flight) => ({
      id: flight._id.toString(),
      flightNumber: flight.flightNumber,
      departureAirport: flight.departureAirport,
      arrivalAirport: flight.arrivalAirport,
      departureTimeUtc: flight.departureTimeUtc,
      arrivalTimeUtc: flight.arrivalTimeUtc,
      departureTimeLocal: formatDeparture(flight.departureTimeUtc.getTime()),
      arrivalTimeLocal: formatArrival(flight.arrivalTimeUtc.getTime()),
      departureTimeZone,
      arrivalTimeZone,
      airline: {
        id: flight.airline._id.toString(),
        code: flight.airline.code,
        name: flight.airline.name,
      },
      cabins: flight.cabins.map(
        ({ _id, cabinClass, price, availableSeats }) => ({
          id: _id.toString(),
          cabinClass,
          price,
          availableSeats,
          ...(passengers && estimateCabinFare(price, passengers)),
        }),
      ),
    }));
    return {
      items,
      page,
      pageSize: FLIGHT_SEARCH_PAGE_SIZE,
      total,
      totalPages: Math.ceil(total / FLIGHT_SEARCH_PAGE_SIZE),
      ...(total === 0 && { message: 'No flights found' }),
    };
  }

  async create(moderatorId: string, dto: CreateFlightDto) {
    const airlineId = await this.assignedAirlineId(moderatorId);
    const { departureTimeZone, arrivalTimeZone } = await this.routeTimeZones(
      dto.departureAirport,
      dto.arrivalAirport,
    );
    const departureTimeUtc = airportLocalTimeToUtc(
      dto.departureLocalDateTime,
      departureTimeZone,
      'departureLocalDateTime',
    );
    const arrivalTimeUtc = airportLocalTimeToUtc(
      dto.arrivalLocalDateTime,
      arrivalTimeZone,
      'arrivalLocalDateTime',
    );

    if (departureTimeUtc.getTime() <= Date.now()) {
      throw new BadRequestException('Departure time must be in the future');
    }
    if (arrivalTimeUtc <= departureTimeUtc) {
      throw new BadRequestException('Arrival must be after departure');
    }

    try {
      const flight = await this.flights.create({
        airlineId,
        flightNumber: dto.flightNumber,
        departureAirport: dto.departureAirport,
        arrivalAirport: dto.arrivalAirport,
        departureTimeUtc,
        arrivalTimeUtc,
        departureLocalDate: dto.departureLocalDateTime.slice(0, 10),
      });
      return {
        id: flight._id.toString(),
        airlineId: flight.airlineId.toString(),
        flightNumber: flight.flightNumber,
        departureAirport: flight.departureAirport,
        arrivalAirport: flight.arrivalAirport,
        departureTimeUtc: flight.departureTimeUtc,
        arrivalTimeUtc: flight.arrivalTimeUtc,
        departureLocalDate: flight.departureLocalDate,
        status: flight.status,
      };
    } catch (error) {
      if (error instanceof mongo.MongoServerError && error.code === 11000) {
        throw new ConflictException(
          'This airline already uses that flight number on the local departure date',
        );
      }
      throw error;
    }
  }

  async addCabin(moderatorId: string, flightId: string, dto: CreateCabinDto) {
    const airlineId = await this.assignedAirlineId(moderatorId);
    const cabin: CabinInventory = {
      _id: new Types.ObjectId(),
      cabinClass: dto.cabinClass,
      totalSeats: dto.totalSeats,
      price: dto.price,
      freeBaggageAllowance: dto.freeBaggageAllowance,
      maxWeightPerBagKg: dto.maxWeightPerBagKg,
      bookedSeats: 0,
      heldSeats: 0,
    };
    const now = new Date(Date.now());

    // Check the class in the same write that adds it. A separate existence
    // check would let concurrent requests both add the same class.
    const result = await this.flights
      .updateOne(
        {
          _id: flightId,
          airlineId,
          status: FlightStatus.SCHEDULED,
          departureTimeUtc: { $gt: now },
          'cabins.cabinClass': { $ne: cabin.cabinClass },
        },
        { $push: { cabins: cabin } },
        { runValidators: true },
      )
      .exec();

    if (result.matchedCount === 0) {
      const flight = await this.flights
        .findById(flightId)
        .select('airlineId status departureTimeUtc')
        .lean()
        .exec();
      if (!flight) throw new NotFoundException('Flight not found');
      if (!flight.airlineId.equals(airlineId)) {
        throw new ForbiddenException(
          'You can only add cabins to flights for your assigned airline',
        );
      }
      if (
        flight.status !== FlightStatus.SCHEDULED ||
        flight.departureTimeUtc <= now
      ) {
        throw new ConflictException(
          'Cabins can only be added to a scheduled flight before departure',
        );
      }
      throw new ConflictException(
        'That cabin class already exists on the flight',
      );
    }

    return this.cabinView(cabin);
  }

  async updateCabin(
    moderatorId: string,
    flightId: string,
    cabinId: string,
    dto: UpdateCabinDto,
  ) {
    const { price, totalSeats } = dto;
    if (price === undefined && totalSeats === undefined) {
      throw new BadRequestException('Provide a price or seat count to update');
    }

    const airlineId = await this.assignedAirlineId(moderatorId);
    const flight = await this.flights.findById(flightId).lean().exec();
    if (!flight) throw new NotFoundException('Flight not found');
    if (!flight.airlineId.equals(airlineId)) {
      throw new ForbiddenException(
        'You can only edit cabins for your assigned airline',
      );
    }
    const now = new Date(Date.now());
    if (
      flight.status !== FlightStatus.SCHEDULED ||
      flight.departureTimeUtc <= now
    ) {
      throw new ConflictException(
        'Cabins can only be edited on a scheduled flight before departure',
      );
    }
    const cabin = flight.cabins?.find(({ _id }) => _id.equals(cabinId));
    if (!cabin) throw new NotFoundException('Cabin not found');

    const bookedSeats = cabin.bookedSeats ?? 0;
    const heldSeats = cabin.heldSeats ?? 0;
    if (totalSeats !== undefined && totalSeats < bookedSeats + heldSeats) {
      throw new ConflictException(
        'Seat count cannot be below the seats booked or held',
      );
    }

    const changes: Record<string, number> = {};
    if (price !== undefined) changes['cabins.$.price'] = price;
    if (totalSeats !== undefined) changes['cabins.$.totalSeats'] = totalSeats;

    // Match the same inventory snapshot at write time. Missing legacy
    // counters are equivalent to zero until the first booking updates them.
    const updated = await this.flights
      .findOneAndUpdate(
        {
          _id: flightId,
          airlineId,
          status: FlightStatus.SCHEDULED,
          departureTimeUtc: { $gt: new Date(Date.now()) },
          cabins: {
            $elemMatch: {
              _id: cabin._id,
              ...(totalSeats !== undefined && {
                bookedSeats:
                  bookedSeats === 0 ? { $in: [0, null] } : bookedSeats,
                heldSeats: heldSeats === 0 ? { $in: [0, null] } : heldSeats,
              }),
            },
          },
        },
        { $set: changes },
        { returnDocument: 'after', runValidators: true },
      )
      .lean()
      .exec();
    const saved = updated?.cabins.find(({ _id }) => _id.equals(cabinId));
    if (!saved) {
      throw new ConflictException('Flight or cabin inventory changed. Retry.');
    }
    return this.cabinView(saved);
  }

  private cabinView(cabin: CabinInventory) {
    return {
      id: cabin._id.toString(),
      cabinClass: cabin.cabinClass,
      totalSeats: cabin.totalSeats,
      price: cabin.price,
      freeBaggageAllowance: cabin.freeBaggageAllowance,
      maxWeightPerBagKg: cabin.maxWeightPerBagKg,
    };
  }

  private async assignedAirlineId(
    moderatorId: string,
  ): Promise<Types.ObjectId> {
    // Read the FLT-01 assignment directly from its existing collection.
    const airlines = await this.connection
      .collection<AirlineAssignment>('airlines')
      .find(
        { moderatorId: new Types.ObjectId(moderatorId) },
        { projection: { _id: 1 } },
      )
      .limit(2)
      .toArray();
    if (airlines.length !== 1) {
      throw new ForbiddenException('Exactly one assigned airline is required');
    }
    return airlines[0]._id;
  }

  private async routeTimeZones(
    departureAirport: string,
    arrivalAirport: string,
  ) {
    if (departureAirport === arrivalAirport) {
      throw new BadRequestException(
        'Departure and arrival airports must be different',
      );
    }
    const airports = await this.airportReferences(
      departureAirport,
      arrivalAirport,
    );
    return {
      departureTimeZone: this.airportTimeZone(airports, departureAirport),
      arrivalTimeZone: this.airportTimeZone(airports, arrivalAirport),
    };
  }

  private airportReferences(departureAirport: string, arrivalAirport: string) {
    return this.airports
      .find({ iata_code: { $in: [departureAirport, arrivalAirport] } })
      .select('iata_code name city_id country_code time_zone -_id')
      .lean()
      .exec();
  }

  private airportView(airport: RefAirport) {
    return {
      iata: airport.iata_code,
      name: airport.name,
      cityId: airport.city_id,
      countryCode: airport.country_code,
      timeZone: airport.time_zone,
    };
  }

  private airportTimeZone(airports: RefAirport[], code: string): string {
    const airport = airports.find((record) => record.iata_code === code);
    if (!airport) throw new BadRequestException(`Unknown airport: ${code}`);
    if (!airport.time_zone) {
      throw new InternalServerErrorException(
        `Airport ${code} has no time zone`,
      );
    }
    return airport.time_zone;
  }
}
