import { Types } from 'mongoose';

import {
  buildCityGroups,
  buildDays,
  ItinerarySource,
  parseDateOnly,
  toItinerarySummary,
} from './itinerary-view';
import { ItineraryVisibility } from './schemas/itinerary.schema';

function makeItinerary(cityIds: string[]): ItinerarySource {
  return {
    _id: new Types.ObjectId(),
    ownerId: new Types.ObjectId(),
    title: 'Trip',
    countries: ['EG', 'FR'],
    startDate: parseDateOnly('2026-12-30'),
    visibility: ItineraryVisibility.PRIVATE,
    isHidden: false,
    days: cityIds.map((cityId) => ({ _id: new Types.ObjectId(), cityId })),
    clonedFrom: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('itinerary view helpers', () => {
  it('derives day numbers and dates from position and start date (ITN-05)', () => {
    const days = buildDays(makeItinerary(['cairo', 'cairo', 'paris']));

    expect(days.map((d) => d.dayNumber)).toEqual([1, 2, 3]);
    // Crosses a year boundary to prove plain UTC day arithmetic is used.
    expect(days.map((d) => d.date)).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ]);
  });

  it('groups consecutive days in the same city (ITN-09, ITN-25 dates)', () => {
    const groups = buildCityGroups(
      makeItinerary(['cairo', 'cairo', 'paris', 'cairo']),
    );

    expect(
      groups.map(({ cityId, dayCount, checkIn, checkOut }) => ({
        cityId,
        dayCount,
        checkIn,
        checkOut,
      })),
    ).toEqual([
      {
        cityId: 'cairo',
        dayCount: 2,
        checkIn: '2026-12-30',
        checkOut: '2027-01-01',
      },
      {
        cityId: 'paris',
        dayCount: 1,
        checkIn: '2027-01-01',
        checkOut: '2027-01-02',
      },
      {
        cityId: 'cairo',
        dayCount: 1,
        checkIn: '2027-01-02',
        checkOut: '2027-01-03',
      },
    ]);
  });

  it('reports dayCount and endDate in the list summary (ITN-03)', () => {
    expect(toItinerarySummary(makeItinerary([]))).toMatchObject({
      dayCount: 0,
      endDate: null,
      startDate: '2026-12-30',
    });
    expect(toItinerarySummary(makeItinerary(['cairo', 'paris']))).toMatchObject(
      {
        dayCount: 2,
        endDate: '2026-12-31',
      },
    );
  });
});
