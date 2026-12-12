import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types, mongo } from 'mongoose';
import type { ClientSession, QueryFilter } from 'mongoose';
import type { AirlineCancellationPolicy } from '../airlines/schemas/cancellation-policy.schema';
import { HOLD_MINUTES } from '../flight-bookings/flight-bookings.constants';
import { PLATFORM_CURRENCY } from '../itineraries/common/platform-currency';
import { ITINERARY_AIRPORT_MODEL } from '../itineraries/schemas/reference-data.schema';
import type { RefAirport } from '../itineraries/schemas/reference-data.schema';
import { Notification } from '../notifications/schemas/notification.schema';
import { NotificationEmailService } from '../notifications/notification-email.service';
import {
  airportLocalTimeFormatter,
  airportLocalTimeToUtc,
} from './airport-local-time';
import type { CreateCabinDto } from './dto/create-cabin.dto';
import type { CreateFlightDto } from './dto/create-flight.dto';
import type { ListMyFlightsQueryDto } from './dto/list-my-flights-query.dto';
import {
  FLIGHT_SEARCH_PAGE_SIZE,
  type SearchFlightsQueryDto,
} from './dto/search-flights-query.dto';
import type { UpdateCabinDto } from './dto/update-cabin.dto';
import type { UpdateFlightScheduleDto } from './dto/update-flight-schedule.dto';
import {
  FLIGHT_SCHEDULE_BOOKING_READER,
  type FlightScheduleBookingReader,
} from './flight-schedule-bookings.port';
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
import { baggageRules, cancellationTiers } from './flight-policies';
import { effectiveFlightStatus } from './flight-status';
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
  cancellationPolicy?: AirlineCancellationPolicy | null;
}

interface FlightTimeZones {
  departureTimeZone: string;
  arrivalTimeZone: string;
}

type FlightSchedule = Pick<
  Flight,
  | 'departureAirport'
  | 'arrivalAirport'
  | 'departureTimeUtc'
  | 'arrivalTimeUtc'
  | 'departureLocalDate'
>;

function localDepartureDate(instant: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      calendar: 'iso8601',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(instant)
      .map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

@Injectable()
export class FlightsService implements OnModuleInit {
  private readonly logger = new Logger(FlightsService.name);

  constructor(
    @InjectModel(Flight.name) private readonly flights: Model<Flight>,
    @InjectModel(ITINERARY_AIRPORT_MODEL)
    private readonly airports: Model<RefAirport>,
    @InjectConnection() private readonly connection: Connection,
    @InjectModel(Notification.name)
    private readonly notifications: Model<Notification>,
    @Optional()
    @Inject(FLIGHT_SCHEDULE_BOOKING_READER)
    private readonly scheduleBookings?: FlightScheduleBookingReader,
    @Optional() private readonly email?: NotificationEmailService,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.flights.init();
  }

  /**
   * FLT-11, FLT-22: seats of holds that ran out count as free at once, not
   * only after the next sweep. A failure here must not stop the reading; the
   * counters then are at most one sweep old.
   */
  private async releaseExpiredHolds(): Promise<void> {
    try {
      await this.scheduleBookings?.releaseExpiredHolds?.();
    } catch (error) {
      this.logger.warn(`Releasing expired holds failed: ${String(error)}`);
    }
  }

  async getDetails(id: string) {
    await this.releaseExpiredHolds();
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
      status: effectiveFlightStatus(flight.status, flight.departureTimeUtc),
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
      currency: PLATFORM_CURRENCY,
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
    await this.releaseExpiredHolds();
    // FLT-22: the entire hold must fit before departure. Apply this before
    // computing round-trip bounds, totals, sorting and pagination.
    const cutoff = new Date(Date.now() + HOLD_MINUTES * 60_000);
    const outbound: FlightSearchLeg = {
      airlineId: query.airlineId
        ? new Types.ObjectId(query.airlineId)
        : undefined,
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
        cutoff,
        passengers,
      );
    }

    const typedPassengers =
      query.passengers === undefined ? passengers : undefined;
    const page = await this.searchLeg(
      outbound,
      timeZones,
      cutoff,
      typedPassengers,
    );
    return typedPassengers ? { ...page, passengers: typedPassengers } : page;
  }

  private async searchRoundTrip(
    outbound: FlightSearchLeg,
    inbound: FlightSearchLeg,
    timeZones: FlightTimeZones,
    cutoff: Date,
    passengers: SearchPassengers,
  ) {
    const [outboundBounds, inboundBounds] = await Promise.all(
      [outbound, inbound].map(async (leg) => {
        const [bounds] = await this.flights
          .aggregate<FlightSearchBounds>(
            flightSearchBoundsPipeline(leg, cutoff),
          )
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
        cutoff,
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
    return this.flightSearchView(
      result,
      query.page,
      timeZones,
      passengers,
      !!query.airlineId,
    );
  }

  private flightSearchView(
    result: FlightSearchPage | undefined,
    page: number,
    { departureTimeZone, arrivalTimeZone }: FlightTimeZones,
    passengers?: SearchPassengers,
    includePolicies = false,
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
      currency: PLATFORM_CURRENCY,
      airline: {
        id: flight.airline._id.toString(),
        code: flight.airline.code,
        name: flight.airline.name,
      },
      ...(includePolicies && {
        cancellationTiers: cancellationTiers(flight.airline.cancellationPolicy),
      }),
      cabins: flight.cabins.map((cabin) => ({
        id: cabin._id.toString(),
        cabinClass: cabin.cabinClass,
        price: cabin.price,
        availableSeats: cabin.availableSeats,
        ...(passengers && estimateCabinFare(cabin.price, passengers)),
        ...(includePolicies &&
          cabin.freeBaggageAllowance != null &&
          cabin.maxWeightPerBagKg != null && {
            baggage: baggageRules(
              {
                freeBaggageAllowance: cabin.freeBaggageAllowance,
                maxWeightPerBagKg: cabin.maxWeightPerBagKg,
              },
              flight.airline.baggagePolicy,
            ),
          }),
      })),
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
      return this.flightView(flight);
    } catch (error) {
      if (error instanceof mongo.MongoServerError && error.code === 11000) {
        throw new ConflictException(
          'This airline already uses that flight number on the local departure date',
        );
      }
      throw error;
    }
  }

  async updateSchedule(
    moderatorId: string,
    flightId: string,
    dto: UpdateFlightScheduleDto,
  ) {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException(
        'Provide an airport or local time to update',
      );
    }

    const airlineId = await this.assignedAirlineId(moderatorId);
    const flight = await this.flights.findById(flightId).lean().exec();
    if (!flight) throw new NotFoundException('Flight not found');
    if (!flight.airlineId.equals(airlineId)) {
      throw new ForbiddenException(
        'You can only edit flights for your assigned airline',
      );
    }
    if (
      effectiveFlightStatus(flight.status, flight.departureTimeUtc) !==
      FlightStatus.SCHEDULED
    ) {
      throw new ConflictException(
        'Only scheduled flights before departure can be edited',
      );
    }

    const departureAirport = dto.departureAirport ?? flight.departureAirport;
    const arrivalAirport = dto.arrivalAirport ?? flight.arrivalAirport;
    const airportsChanged =
      departureAirport !== flight.departureAirport ||
      arrivalAirport !== flight.arrivalAirport;
    const hasBookings =
      flight.hasBookings ||
      flight.cabins?.some(
        ({ bookedSeats, heldSeats }) =>
          (bookedSeats ?? 0) + (heldSeats ?? 0) > 0,
      );
    if (airportsChanged && hasBookings) {
      throw new ConflictException(
        'Airports cannot change after a booking is made',
      );
    }
    if (departureAirport === arrivalAirport) {
      throw new BadRequestException(
        'Departure and arrival airports must be different',
      );
    }

    const airports = await this.airports
      .find({ iata_code: { $in: [departureAirport, arrivalAirport] } })
      .select('iata_code time_zone -_id')
      .lean()
      .exec();
    const departureTimeZone = this.airportTimeZone(airports, departureAirport);
    const arrivalTimeZone = this.airportTimeZone(airports, arrivalAirport);
    const departureTimeUtc =
      dto.departureLocalDateTime === undefined
        ? flight.departureTimeUtc
        : airportLocalTimeToUtc(
            dto.departureLocalDateTime,
            departureTimeZone,
            'departureLocalDateTime',
          );
    const arrivalTimeUtc =
      dto.arrivalLocalDateTime === undefined
        ? flight.arrivalTimeUtc
        : airportLocalTimeToUtc(
            dto.arrivalLocalDateTime,
            arrivalTimeZone,
            'arrivalLocalDateTime',
          );

    const now = new Date(Date.now());
    if (departureTimeUtc <= now) {
      throw new BadRequestException('Departure time must be in the future');
    }
    if (arrivalTimeUtc <= departureTimeUtc) {
      throw new BadRequestException('Arrival must be after departure');
    }
    const timesChanged =
      departureTimeUtc.getTime() !== flight.departureTimeUtc.getTime() ||
      arrivalTimeUtc.getTime() !== flight.arrivalTimeUtc.getTime();
    if (!airportsChanged && !timesChanged) return this.flightView(flight);

    const schedule: FlightSchedule = {
      departureAirport,
      arrivalAirport,
      departureTimeUtc,
      arrivalTimeUtc,
      departureLocalDate: localDepartureDate(
        departureTimeUtc,
        departureTimeZone,
      ),
    };
    const filter: QueryFilter<Flight> = {
      _id: flight._id,
      airlineId,
      status: FlightStatus.SCHEDULED,
      departureAirport: flight.departureAirport,
      arrivalAirport: flight.arrivalAirport,
      departureTimeUtc: { $eq: flight.departureTimeUtc, $gt: now },
      arrivalTimeUtc: flight.arrivalTimeUtc,
    };
    if (!hasBookings) {
      // The first booking and its lock must be written together. If it
      // races with this edit, the schedule write must no longer match.
      filter.hasBookings = { $ne: true };
      filter.cabins = {
        $not: {
          $elemMatch: {
            $or: [{ bookedSeats: { $gt: 0 } }, { heldSeats: { $gt: 0 } }],
          },
        },
      };
      return this.saveSchedule(filter, schedule);
    }

    const bookings = this.scheduleBookings;
    if (!bookings) {
      throw new ServiceUnavailableException(
        'Confirmed-booking notifications are unavailable for this flight',
      );
    }

    // Make the schedule write and its inbox notifications visible together.
    const notification = {
      type: 'flight_schedule_changed',
      title: 'Flight schedule changed',
      message: 'Your flight has new departure or arrival times.',
    };
    const { saved, userIds } = await this.connection.transaction(
      async (session) => {
        const saved = await this.saveSchedule(filter, schedule, session);
        // FLT-05: the bookings keep their own copy of the times; update it too
        await bookings.rescheduleBookings?.(
          flight._id,
          {
            departureTime: saved.departureTimeUtc,
            arrivalTime: saved.arrivalTimeUtc,
          },
          session,
        );
        const recipients = await bookings.confirmedUserIds(flight._id, session);
        const userIds = new Set(recipients.map((id) => id.toString()));
        if (userIds.size > 0) {
          await this.notifications.insertMany(
            [...userIds].map((id) => ({
              userId: new Types.ObjectId(id),
              ...notification,
              data: {
                flightId: saved.id,
                departureTimeUtc: saved.departureTimeUtc.toISOString(),
                arrivalTimeUtc: saved.arrivalTimeUtc.toISOString(),
              },
              readAt: null,
            })),
            { session },
          );
        }
        return { saved, userIds };
      },
    );
    const email = this.email;
    if (email) {
      await Promise.all(
        [...userIds].map((id) => email.sendNotification(id, notification)),
      );
    }
    return saved;
  }

  private async saveSchedule(
    filter: QueryFilter<Flight>,
    schedule: FlightSchedule,
    session?: ClientSession,
  ) {
    try {
      const saved = await this.flights
        .findOneAndUpdate(
          filter,
          { $set: schedule },
          {
            returnDocument: 'after',
            runValidators: true,
            session,
          },
        )
        .lean()
        .exec();
      if (!saved) {
        throw new ConflictException(
          'Flight schedule or booking state changed. Reload and retry.',
        );
      }
      return this.flightView(saved);
    } catch (error) {
      if (error instanceof mongo.MongoServerError && error.code === 11000) {
        throw new ConflictException(
          'This airline already uses that flight number on the local departure date',
        );
      }
      throw error;
    }
  }

  /**
   * GET /api/flights/mine (FLT-06, FLT-29): the moderator's own flights in
   * every status, with seats left per cabin, 10 per page (GEN-05).
   */
  async listMine(moderatorId: string, query: ListMyFlightsQueryDto) {
    const airlineId = await this.assignedAirlineId(moderatorId);
    const when = query.when ?? 'upcoming';
    const page = query.page ?? 1;
    const now = new Date();
    const filter =
      when === 'upcoming'
        ? { airlineId, departureTimeUtc: { $gt: now } }
        : { airlineId, departureTimeUtc: { $lte: now } };
    const [rows, totalItems] = await Promise.all([
      this.flights
        .find(filter)
        .sort({ departureTimeUtc: when === 'upcoming' ? 1 : -1 })
        .skip((page - 1) * FLIGHT_SEARCH_PAGE_SIZE)
        .limit(FLIGHT_SEARCH_PAGE_SIZE)
        .lean()
        .exec(),
      this.flights.countDocuments(filter).exec(),
    ]);
    return {
      when,
      items: rows.map((flight) => ({
        ...this.flightView(flight),
        hasBookings: flight.hasBookings,
        cabins: (flight.cabins ?? []).map((cabin) => ({
          cabinClass: cabin.cabinClass,
          totalSeats: cabin.totalSeats,
          bookedSeats: cabin.bookedSeats ?? 0,
          heldSeats: cabin.heldSeats ?? 0,
          seatsRemaining: Math.max(
            0,
            cabin.totalSeats -
              (cabin.bookedSeats ?? 0) -
              (cabin.heldSeats ?? 0),
          ),
        })),
      })),
      meta: {
        page,
        pageSize: FLIGHT_SEARCH_PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / FLIGHT_SEARCH_PAGE_SIZE),
      },
    };
  }

  private flightView(flight: Flight & { _id: Types.ObjectId }) {
    return {
      id: flight._id.toString(),
      airlineId: flight.airlineId.toString(),
      flightNumber: flight.flightNumber,
      departureAirport: flight.departureAirport,
      arrivalAirport: flight.arrivalAirport,
      departureTimeUtc: flight.departureTimeUtc,
      arrivalTimeUtc: flight.arrivalTimeUtc,
      departureLocalDate: flight.departureLocalDate,
      status: effectiveFlightStatus(flight.status, flight.departureTimeUtc),
    };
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
        effectiveFlightStatus(
          flight.status,
          flight.departureTimeUtc,
          now.getTime(),
        ) !== FlightStatus.SCHEDULED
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
      effectiveFlightStatus(
        flight.status,
        flight.departureTimeUtc,
        now.getTime(),
      ) !== FlightStatus.SCHEDULED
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
      currency: PLATFORM_CURRENCY,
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
