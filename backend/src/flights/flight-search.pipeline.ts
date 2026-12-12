import type { PipelineStage, Types } from 'mongoose';
import type { Airline } from '../airlines/schemas/airline.schema';
import type { CabinClass } from '../itineraries/flight-search.port';
import {
  FLIGHT_SEARCH_PAGE_SIZE,
  type FlightSearchSort,
} from './dto/search-flights-query.dto';
import { FlightStatus } from './schemas/flight.schema';

export interface FlightSearchPage {
  items: {
    _id: Types.ObjectId;
    flightNumber: string;
    departureAirport: string;
    arrivalAirport: string;
    departureTimeUtc: Date;
    arrivalTimeUtc: Date;
    airline: {
      _id: Types.ObjectId;
      code: string;
      name: string;
    } & Partial<Pick<Airline, 'baggagePolicy' | 'cancellationPolicy'>>;
    cabins: {
      _id: Types.ObjectId;
      cabinClass: CabinClass;
      price: number;
      availableSeats: number;
      freeBaggageAllowance?: number;
      maxWeightPerBagKg?: number;
    }[];
  }[];
  totals: { count: number }[];
}

export interface FlightSearchLeg {
  departureAirport: string;
  arrivalAirport: string;
  departureDate: string;
  passengers: number;
  page: number;
  airlineId?: Types.ObjectId;
  cabinClass?: CabinClass;
  minPrice?: number;
  maxPrice?: number;
  sortBy?: FlightSearchSort;
}

export interface FlightSearchBounds {
  earliestArrival: Date;
  latestDeparture: Date;
}

function eligibleFlights(
  query: FlightSearchLeg,
  now: Date,
  arrivalBefore?: Date,
): PipelineStage[] {
  const cabinFilters = [
    { $gte: ['$$cabin.availableSeats', query.passengers] },
    ...(query.cabinClass
      ? [{ $eq: ['$$cabin.cabinClass', query.cabinClass] }]
      : []),
    ...(query.minPrice === undefined
      ? []
      : [{ $gte: ['$$cabin.price', query.minPrice] }]),
    ...(query.maxPrice === undefined
      ? []
      : [{ $lte: ['$$cabin.price', query.maxPrice] }]),
  ];

  return [
    {
      $match: {
        departureAirport: query.departureAirport,
        arrivalAirport: query.arrivalAirport,
        departureLocalDate: query.departureDate,
        ...(query.airlineId && { airlineId: query.airlineId }),
        status: FlightStatus.SCHEDULED,
        departureTimeUtc: { $gt: now },
        ...(arrivalBefore && { arrivalTimeUtc: { $lt: arrivalBefore } }),
      },
    },
    {
      $set: {
        cabins: {
          $map: {
            input: { $ifNull: ['$cabins', []] },
            as: 'cabin',
            in: {
              _id: '$$cabin._id',
              cabinClass: '$$cabin.cabinClass',
              price: '$$cabin.price',
              ...(query.airlineId && {
                freeBaggageAllowance: '$$cabin.freeBaggageAllowance',
                maxWeightPerBagKg: '$$cabin.maxWeightPerBagKg',
              }),
              availableSeats: {
                $subtract: [
                  '$$cabin.totalSeats',
                  {
                    $add: [
                      { $ifNull: ['$$cabin.bookedSeats', 0] },
                      { $ifNull: ['$$cabin.heldSeats', 0] },
                    ],
                  },
                ],
              },
            },
          },
        },
      },
    },
    {
      $set: {
        cabins: {
          $filter: {
            input: '$cabins',
            as: 'cabin',
            cond: { $and: cabinFilters },
          },
        },
      },
    },
    { $match: { 'cabins.0': { $exists: true } } },
    {
      $lookup: {
        from: 'airlines',
        localField: 'airlineId',
        foreignField: '_id',
        as: 'airline',
      },
    },
    { $unwind: '$airline' },
    { $match: { 'airline.isActive': true } },
  ];
}

const departureOrder: PipelineStage.Sort = {
  $sort: { departureTimeUtc: 1, _id: 1 },
};

function computedOrder(sortBy: FlightSearchSort | undefined): PipelineStage[] {
  switch (sortBy) {
    case 'price':
      return [
        { $set: { sortValue: { $min: '$cabins.price' } } },
        { $sort: { sortValue: 1, departureTimeUtc: 1, _id: 1 } },
      ];
    case 'duration':
      return [
        {
          $set: {
            sortValue: { $subtract: ['$arrivalTimeUtc', '$departureTimeUtc'] },
          },
        },
        { $sort: { sortValue: 1, departureTimeUtc: 1, _id: 1 } },
      ];
    default:
      return [];
  }
}

export function flightSearchBoundsPipeline(
  query: FlightSearchLeg,
  now: Date,
): PipelineStage[] {
  return [
    ...eligibleFlights(query, now),
    {
      $group: {
        _id: null,
        earliestArrival: { $min: '$arrivalTimeUtc' },
        latestDeparture: { $max: '$departureTimeUtc' },
      },
    },
  ];
}

export function flightSearchPipeline(
  query: FlightSearchLeg,
  now: Date,
  arrivalBefore?: Date,
): PipelineStage[] {
  const [match, ...remaining] = eligibleFlights(query, now, arrivalBefore);
  const order = computedOrder(query.sortBy);
  return [
    match,
    ...(order.length ? [] : [departureOrder]),
    ...remaining,
    ...order,
    {
      $facet: {
        items: [
          { $skip: (query.page - 1) * FLIGHT_SEARCH_PAGE_SIZE },
          { $limit: FLIGHT_SEARCH_PAGE_SIZE },
          {
            $project: {
              flightNumber: 1,
              departureAirport: 1,
              arrivalAirport: 1,
              departureTimeUtc: 1,
              arrivalTimeUtc: 1,
              'airline._id': 1,
              'airline.code': 1,
              'airline.name': 1,
              ...(query.airlineId && {
                'airline.baggagePolicy': 1,
                'airline.cancellationPolicy.tiers': 1,
              }),
              cabins: 1,
            },
          },
        ],
        totals: [{ $count: 'count' }],
      },
    },
  ];
}
