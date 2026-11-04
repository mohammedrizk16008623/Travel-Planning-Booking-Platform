import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/mongoose';
import { Connection, Model } from 'mongoose';

import { AuthenticatedUser } from './auth/authenticated-user';
import { AddDayDto, ReorderDayDto, UpdateDayDto } from './dto/day.dto';
import { ItinerariesService } from './itineraries.service';
import { ItineraryCascadeService } from './itinerary-cascade.service';
import {
  ItineraryDocument,
  MAX_ITINERARY_DAYS,
} from './schemas/itinerary.schema';
import { ITINERARY_CITY_MODEL, RefCity } from './schemas/reference-data.schema';

/**
 * ITN-05, ITN-07, ITN-08: manage the days of an itinerary.
 *
 * Days are embedded in the itinerary and their number/date are derived from
 * their position, so every operation here only inserts, removes or moves an
 * element of `days`; renumbering and re-dating happen automatically.
 *
 * Every write goes through ItinerariesService.saveOrConflict, which relies on
 * the schema's optimistic concurrency: two concurrent changes to the same
 * itinerary cannot both succeed (the second one gets 409). This is what stops
 * two simultaneous "add day" requests from creating a 61st day.
 *
 * Error convention: 400 = invalid request on its own; 404 = itinerary/day not
 * found (or not yours); 409 = valid request that conflicts with the
 * itinerary's current state.
 */
@Injectable()
export class ItineraryDaysService {
  constructor(
    private readonly itinerariesService: ItinerariesService,
    @InjectModel(ITINERARY_CITY_MODEL)
    private readonly cityModel: Model<RefCity>,
    @InjectConnection()
    private readonly connection: Connection,
    private readonly cascade: ItineraryCascadeService,
  ) {}

  /** ITN-05: add a day at `position` (1-based), or at the end. */
  async addDay(user: AuthenticatedUser, itineraryId: string, dto: AddDayDto) {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    const dayCount = itinerary.days.length;

    if (dayCount >= MAX_ITINERARY_DAYS) {
      throw new ConflictException(
        `An itinerary can have at most ${MAX_ITINERARY_DAYS} days`,
      );
    }

    const position = dto.position ?? dayCount + 1;
    if (position > dayCount + 1) {
      throw new BadRequestException(
        `position must be between 1 and ${dayCount + 1}`,
      );
    }

    await this.assertCityAllowed(itinerary, dto.cityId);

    itinerary.days.splice(position - 1, 0, {
      cityId: dto.cityId,
      notes: dto.notes ?? '',
    });

    await this.itinerariesService.saveOrConflict(itinerary);
    return this.itinerariesService.buildDetail(itinerary);
  }

  /** ITN-05: change a day's city and/or notes. */
  async updateDay(
    user: AuthenticatedUser,
    itineraryId: string,
    dayId: string,
    dto: UpdateDayDto,
  ) {
    if (dto.cityId === undefined && dto.notes === undefined) {
      throw new BadRequestException('Nothing to update');
    }

    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    const day = this.getDayOrThrow(itinerary, dayId);

    if (dto.cityId !== undefined) {
      await this.assertCityAllowed(itinerary, dto.cityId);
      day.cityId = dto.cityId;
    }
    if (dto.notes !== undefined) {
      day.notes = dto.notes;
    }

    await this.itinerariesService.saveOrConflict(itinerary);
    return this.itinerariesService.buildDetail(itinerary);
  }

  /**
   * ITN-07: delete a day and everything attached to it (its activities), in
   * one transaction. Remaining days are renumbered and re-dated
   * automatically because both are derived from position. Image files are
   * deleted only after the commit.
   */
  async removeDay(user: AuthenticatedUser, itineraryId: string, dayId: string) {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );
    const day = this.getDayOrThrow(itinerary, dayId);
    let filesToDelete: string[] = [];

    await this.connection.transaction(async (session) => {
      itinerary.days.pull({ _id: day._id });
      await this.itinerariesService.saveOrConflict(itinerary, session);
      filesToDelete = await this.cascade.deleteForDay(
        itinerary._id,
        day._id,
        session,
      );
    });

    await this.cascade.removeFiles(filesToDelete);
    return this.itinerariesService.buildDetail(itinerary);
  }

  /** ITN-08: move one day to a new 1-based position. */
  async reorderDay(
    user: AuthenticatedUser,
    itineraryId: string,
    dto: ReorderDayDto,
  ) {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );

    const currentIndex = itinerary.days.findIndex((day) =>
      day._id.equals(dto.dayId),
    );
    if (currentIndex === -1) {
      throw new NotFoundException('Day not found in this itinerary');
    }

    const dayCount = itinerary.days.length;
    if (dto.newPosition > dayCount) {
      throw new BadRequestException(
        `newPosition must be between 1 and ${dayCount}`,
      );
    }

    const targetIndex = dto.newPosition - 1;
    if (targetIndex === currentIndex) {
      // Already there: nothing to change, nothing to save.
      return this.itinerariesService.buildDetail(itinerary);
    }

    const [moved] = itinerary.days.splice(currentIndex, 1);
    itinerary.days.splice(targetIndex, 0, moved);

    await this.itinerariesService.saveOrConflict(itinerary);
    return this.itinerariesService.buildDetail(itinerary);
  }

  /** A day id from another itinerary is treated as "not found". */
  private getDayOrThrow(itinerary: ItineraryDocument, dayId: string) {
    const day = itinerary.days.id(dayId);
    if (!day) {
      throw new NotFoundException('Day not found in this itinerary');
    }
    return day;
  }

  /**
   * ITN-05 / ITN-09: the city must be in the seeded list (400 otherwise) and
   * belong to one of the itinerary's countries (409 otherwise).
   */
  private async assertCityAllowed(
    itinerary: ItineraryDocument,
    cityId: string,
  ): Promise<void> {
    const city = await this.cityModel
      .findOne({ city_id: cityId })
      .select('city_id name country_code')
      .lean()
      .exec();

    if (!city) {
      throw new BadRequestException(`Unknown city: ${cityId}`);
    }
    if (!itinerary.countries.includes(city.country_code)) {
      throw new ConflictException(
        `${city.name} (${city.country_code}) is not in this itinerary's countries. Add the country first.`,
      );
    }
  }
}
