import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import {
  ClientSession,
  Connection,
  Error as MongooseError,
  Model,
  Types,
} from 'mongoose';

import { AuthenticatedUser } from './auth/authenticated-user';
import { toTransportCostView, TransportCostView } from './budget-view';
import {
  CreateTransportCostDto,
  UpdateTransportCostDto,
} from './dto/budget.dto';
import { ItinerariesService } from './itineraries.service';
import { ReferenceDataService } from './reference-data.service';
import {
  TransportCost,
  TransportCostDocument,
} from './schemas/transport-cost.schema';

/**
 * ITN-16: add, edit and delete intercity transport costs (mode, from-city,
 * to-city, amount, currency, day).
 *
 * The cities must exist in the seeded list but are NOT required to be in the
 * itinerary's countries: a trip may start from a home city outside them
 * (e.g. Cairo -> Paris on a France-only itinerary).
 */
@Injectable()
export class TransportCostsService {
  constructor(
    @InjectModel(TransportCost.name)
    private readonly transportCostModel: Model<TransportCost>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly itinerariesService: ItinerariesService,
    private readonly referenceData: ReferenceDataService,
  ) {}

  /** ITN-16: add a transport cost to one of my itineraries. */
  async create(
    user: AuthenticatedUser,
    itineraryId: string,
    dto: CreateTransportCostDto,
  ): Promise<TransportCostView> {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    if (!itinerary.days.id(dto.dayId)) {
      throw new NotFoundException('Day not found in this itinerary');
    }
    await this.assertRoute(dto.fromCityId, dto.toCityId);
    await this.referenceData.assertSupportedCurrency(dto.currency);

    let created: TransportCostDocument | undefined;
    await this.connection.transaction(async (session) => {
      // Guards against the day being deleted at the same moment.
      await this.itinerariesService.lockDayForWrite(
        itinerary,
        dto.dayId,
        session,
      );
      [created] = await this.transportCostModel.create(
        [
          {
            ownerId: itinerary.ownerId,
            itineraryId: itinerary._id,
            dayId: new Types.ObjectId(dto.dayId),
            mode: dto.mode,
            fromCityId: dto.fromCityId,
            toCityId: dto.toCityId,
            amount: dto.amount,
            currency: dto.currency,
            note: dto.note ?? '',
          },
        ],
        { session },
      );
    });

    return toTransportCostView(created!);
  }

  /** ITN-16: edit a transport cost. Omitted fields are unchanged. */
  async update(
    user: AuthenticatedUser,
    costId: string,
    dto: UpdateTransportCostDto,
  ): Promise<TransportCostView> {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('Nothing to update');
    }
    const cost = await this.getOwnedOrThrow(user, costId);

    if (dto.fromCityId !== undefined || dto.toCityId !== undefined) {
      // Check the route as it will be after the edit.
      await this.assertRoute(
        dto.fromCityId ?? cost.fromCityId,
        dto.toCityId ?? cost.toCityId,
      );
    }
    if (dto.currency !== undefined) {
      await this.referenceData.assertSupportedCurrency(dto.currency);
    }

    if (dto.mode !== undefined) cost.mode = dto.mode;
    if (dto.fromCityId !== undefined) cost.fromCityId = dto.fromCityId;
    if (dto.toCityId !== undefined) cost.toCityId = dto.toCityId;
    if (dto.amount !== undefined) cost.amount = dto.amount;
    if (dto.currency !== undefined) cost.currency = dto.currency;
    if (dto.note !== undefined) cost.note = dto.note;

    const movesDay = dto.dayId !== undefined && !cost.dayId.equals(dto.dayId);

    if (!movesDay) {
      await this.saveOrConflict(cost);
      return toTransportCostView(cost);
    }

    // Moving to another day: that day must belong to the same itinerary,
    // and the move uses the same protection as create against the target
    // day being deleted at the same moment.
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      cost.itineraryId.toString(),
    );
    if (!itinerary.days.id(dto.dayId!)) {
      throw new NotFoundException('Day not found in this itinerary');
    }
    cost.dayId = new Types.ObjectId(dto.dayId);
    await this.connection.transaction(async (session) => {
      await this.itinerariesService.lockDayForWrite(
        itinerary,
        dto.dayId!,
        session,
      );
      await this.saveOrConflict(cost, session);
    });
    return toTransportCostView(cost);
  }

  /** ITN-16: delete a transport cost. */
  async remove(user: AuthenticatedUser, costId: string): Promise<void> {
    const result = await this.transportCostModel
      .deleteOne(this.ownedFilter(user, costId))
      .exec();
    if (result.deletedCount === 0) {
      throw new NotFoundException('Transport cost not found');
    }
  }

  /** Both cities must exist, and intercity transport needs two cities. */
  private async assertRoute(fromCityId: string, toCityId: string) {
    if (fromCityId === toCityId) {
      throw new BadRequestException(
        'fromCityId and toCityId must be different cities',
      );
    }
    await this.referenceData.assertCitiesExist([fromCityId, toCityId]);
  }

  private async saveOrConflict(
    cost: TransportCostDocument,
    session?: ClientSession,
  ): Promise<void> {
    try {
      await cost.save({ session });
    } catch (error) {
      if (error instanceof MongooseError.VersionError) {
        throw new ConflictException(
          'This transport cost was changed by another request. Reload and try again.',
        );
      }
      throw error;
    }
  }

  private ownedFilter(user: AuthenticatedUser, costId: string) {
    return {
      _id: new Types.ObjectId(costId),
      ownerId: new Types.ObjectId(user.userId),
    };
  }

  private async getOwnedOrThrow(
    user: AuthenticatedUser,
    costId: string,
  ): Promise<TransportCostDocument> {
    const cost = await this.transportCostModel
      .findOne(this.ownedFilter(user, costId))
      .exec();
    if (!cost) {
      throw new NotFoundException('Transport cost not found');
    }
    return cost;
  }
}
