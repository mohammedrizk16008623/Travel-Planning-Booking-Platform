import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Error as MongooseError, Model, Types } from 'mongoose';

import { AuthenticatedUser } from './auth/authenticated-user';
import { BudgetEntryView, toBudgetEntryView } from './budget-view';
import { CreateBudgetEntryDto, UpdateBudgetEntryDto } from './dto/budget.dto';
import { ItinerariesService } from './itineraries.service';
import { ReferenceDataService } from './reference-data.service';
import {
  BudgetEntry,
  BudgetEntryDocument,
} from './schemas/budget-entry.schema';

/**
 * ITN-14: add, edit and delete non-negative daily budget entries.
 * Converted totals are produced by the budget summary (ITN-18), not here.
 */
@Injectable()
export class BudgetEntriesService {
  constructor(
    @InjectModel(BudgetEntry.name)
    private readonly budgetEntryModel: Model<BudgetEntry>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly itinerariesService: ItinerariesService,
    private readonly referenceData: ReferenceDataService,
  ) {}

  /** ITN-14: add a budget entry to a day of one of my itineraries. */
  async create(
    user: AuthenticatedUser,
    itineraryId: string,
    dayId: string,
    dto: CreateBudgetEntryDto,
  ): Promise<BudgetEntryView> {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    if (!itinerary.days.id(dayId)) {
      throw new NotFoundException('Day not found in this itinerary');
    }
    await this.referenceData.assertSupportedCurrency(dto.currency);

    let created: BudgetEntryDocument | undefined;
    await this.connection.transaction(async (session) => {
      // Guards against the day being deleted at the same moment.
      await this.itinerariesService.lockDayForWrite(itinerary, dayId, session);
      [created] = await this.budgetEntryModel.create(
        [
          {
            ownerId: itinerary.ownerId,
            itineraryId: itinerary._id,
            dayId: new Types.ObjectId(dayId),
            category: dto.category,
            amount: dto.amount,
            currency: dto.currency,
            note: dto.note ?? '',
          },
        ],
        { session },
      );
    });

    return toBudgetEntryView(created!);
  }

  /** ITN-14: edit a budget entry. Omitted fields are unchanged. */
  async update(
    user: AuthenticatedUser,
    entryId: string,
    dto: UpdateBudgetEntryDto,
  ): Promise<BudgetEntryView> {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException('Nothing to update');
    }
    const entry = await this.getOwnedOrThrow(user, entryId);

    if (dto.currency !== undefined) {
      await this.referenceData.assertSupportedCurrency(dto.currency);
      entry.currency = dto.currency;
    }
    if (dto.category !== undefined) entry.category = dto.category;
    if (dto.amount !== undefined) entry.amount = dto.amount;
    if (dto.note !== undefined) entry.note = dto.note;

    try {
      await entry.save();
    } catch (error) {
      if (error instanceof MongooseError.VersionError) {
        throw new ConflictException(
          'This budget entry was changed by another request. Reload and try again.',
        );
      }
      throw error;
    }
    return toBudgetEntryView(entry);
  }

  /** ITN-14: delete a budget entry. */
  async remove(user: AuthenticatedUser, entryId: string): Promise<void> {
    const result = await this.budgetEntryModel
      .deleteOne(this.ownedFilter(user, entryId))
      .exec();
    if (result.deletedCount === 0) {
      throw new NotFoundException('Budget entry not found');
    }
  }

  private ownedFilter(user: AuthenticatedUser, entryId: string) {
    return {
      _id: new Types.ObjectId(entryId),
      ownerId: new Types.ObjectId(user.userId),
    };
  }

  private async getOwnedOrThrow(
    user: AuthenticatedUser,
    entryId: string,
  ): Promise<BudgetEntryDocument> {
    const entry = await this.budgetEntryModel
      .findOne(this.ownedFilter(user, entryId))
      .exec();
    if (!entry) {
      throw new NotFoundException('Budget entry not found');
    }
    return entry;
  }
}
