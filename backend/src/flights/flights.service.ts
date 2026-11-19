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
import { airportLocalTimeToUtc } from './airport-local-time';
import type { CreateCabinDto } from './dto/create-cabin.dto';
import type { CreateFlightDto } from './dto/create-flight.dto';
import type { UpdateCabinDto } from './dto/update-cabin.dto';
import type { CabinInventory } from './schemas/cabin-inventory.schema';
import { Flight, FlightStatus } from './schemas/flight.schema';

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
