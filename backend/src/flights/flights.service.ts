import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  OnModuleInit,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model, Types, mongo } from 'mongoose';
import { ITINERARY_AIRPORT_MODEL } from '../itineraries/schemas/reference-data.schema';
import type { RefAirport } from '../itineraries/schemas/reference-data.schema';
import { airportLocalTimeToUtc } from './airport-local-time';
import type { CreateFlightDto } from './dto/create-flight.dto';
import { Flight } from './schemas/flight.schema';

interface AirlineAssignment {
  _id: Types.ObjectId;
  moderatorId: Types.ObjectId;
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

  async create(moderatorId: string, dto: CreateFlightDto) {
    const airlineId = await this.assignedAirlineId(moderatorId);
    if (dto.departureAirport === dto.arrivalAirport) {
      throw new BadRequestException(
        'Departure and arrival airports must be different',
      );
    }

    const airports = await this.airports
      .find({ iata_code: { $in: [dto.departureAirport, dto.arrivalAirport] } })
      .select('iata_code time_zone -_id')
      .lean()
      .exec();
    const departureTimeUtc = airportLocalTimeToUtc(
      dto.departureLocalDateTime,
      this.airportTimeZone(airports, dto.departureAirport),
      'departureLocalDateTime',
    );
    const arrivalTimeUtc = airportLocalTimeToUtc(
      dto.arrivalLocalDateTime,
      this.airportTimeZone(airports, dto.arrivalAirport),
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
