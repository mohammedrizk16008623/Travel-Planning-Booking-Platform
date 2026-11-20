import type { PipelineStage, Types } from 'mongoose';
import type { CabinClass } from '../itineraries/flight-search.port';
import {
  FLIGHT_SEARCH_PAGE_SIZE,
  type SearchFlightsQueryDto,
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
    };
    cabins: {
      _id: Types.ObjectId;
      cabinClass: CabinClass;
      price: number;
      availableSeats: number;
    }[];
  }[];
  totals: { count: number }[];
}

export function flightSearchPipeline(
  query: SearchFlightsQueryDto,
  now: Date,
): PipelineStage[] {
  return [
    {
      $match: {
        departureAirport: query.departureAirport,
        arrivalAirport: query.arrivalAirport,
        departureLocalDate: query.departureDate,
        status: FlightStatus.SCHEDULED,
        departureTimeUtc: { $gt: now },
      },
    },
    { $sort: { departureTimeUtc: 1, _id: 1 } },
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
            cond: { $gte: ['$$cabin.availableSeats', query.passengers] },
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
              cabins: 1,
            },
          },
        ],
        totals: [{ $count: 'count' }],
      },
    },
  ];
}
