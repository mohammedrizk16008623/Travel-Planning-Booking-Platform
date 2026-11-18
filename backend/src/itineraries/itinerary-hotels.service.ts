import { Injectable, NotFoundException } from '@nestjs/common';

import { SearchHotelsQueryDto } from '../hotels/dto/search-hotel.dto';
import { HotelsService } from '../hotels/hotels.service';
import { AuthenticatedUser } from './auth/authenticated-user';
import { ItineraryHotelsQueryDto } from './dto/itinerary-hotels-query.dto';
import { ItinerariesService } from './itineraries.service';
import { buildCityGroups } from './itinerary-view';

/**
 * ITN-25: hotels for one city group of my itinerary, REUSING the hotel
 * search of the Hotels module (HTL-11). Nothing about hotels is
 * re-implemented here; this only works out what to search for:
 *   city      = the group's city
 *   check-in  = the date of the group's first day
 *   check-out = the day after the group's last day
 * Guests and rooms are what the user entered. Hotel search's own rules
 * apply unchanged (e.g. check-in cannot be in the past -> 400).
 */
@Injectable()
export class ItineraryHotelsService {
  constructor(
    private readonly itinerariesService: ItinerariesService,
    private readonly hotelsService: HotelsService,
  ) {}

  async search(
    user: AuthenticatedUser,
    itineraryId: string,
    query: ItineraryHotelsQueryDto,
  ) {
    const itinerary = await this.itinerariesService.getOwnedOrThrow(
      user,
      itineraryId,
    );

    const group = buildCityGroups(itinerary).find((cityGroup) =>
      cityGroup.dayIds.includes(query.dayId),
    );
    if (!group) {
      throw new NotFoundException('Day not found in this itinerary');
    }

    const hotelQuery = Object.assign(new SearchHotelsQueryDto(), {
      cityId: group.cityId,
      checkIn: group.checkIn,
      checkOut: group.checkOut,
      guests: query.guests,
      rooms: query.rooms,
      page: query.page,
    });

    return {
      cityGroup: {
        cityId: group.cityId,
        firstDayNumber: group.firstDayNumber,
        lastDayNumber: group.lastDayNumber,
        dayCount: group.dayCount,
        checkIn: group.checkIn,
        checkOut: group.checkOut,
      },
      hotels: await this.hotelsService.searchHotels(hotelQuery),
    };
  }
}
