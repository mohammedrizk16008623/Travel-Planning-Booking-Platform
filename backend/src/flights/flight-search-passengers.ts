import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import type { SearchFlightsQueryDto } from './dto/search-flights-query.dto';

export interface SearchPassengers {
  adults: number;
  children: number;
  infants: number;
  seatsRequired: number;
}

export function searchPassengers(
  query: SearchFlightsQueryDto,
): SearchPassengers {
  const { passengers, adults, children = 0, infants = 0 } = query;
  if (passengers !== undefined) {
    if (
      [adults, query.children, query.infants].some(
        (count) => count !== undefined,
      )
    ) {
      throw new BadRequestException(
        'Use passengers or typed passenger counts, not both',
      );
    }
    return {
      adults: passengers,
      children: 0,
      infants: 0,
      seatsRequired: passengers,
    };
  }
  if (adults === undefined) {
    throw new BadRequestException('Provide passengers or at least one adult');
  }
  if (infants > adults) {
    throw new BadRequestException(
      'The infant count cannot exceed the adult count',
    );
  }
  const seatsRequired = adults + children;
  if (!Number.isSafeInteger(seatsRequired)) {
    throw new BadRequestException('Seat count exceeds the supported range');
  }
  return { adults, children, infants, seatsRequired };
}

/** Search estimates in the existing fare currency. Payment rounding is separate. */
export function estimateCabinFare(price: number, passengers: SearchPassengers) {
  // Multiply decimal digits by whole tenths before converting back to a
  // JSON number. This avoids totals such as 17.4 + 1.74 = 19.139999999999997.
  const [digits, exponent = '0'] = price.toString().split('e');
  const [whole, fraction = ''] = digits.split('.');
  const mantissa = BigInt(whole + fraction);
  const scale = Number(exponent) - fraction.length - 1;
  const passengerTenths =
    BigInt(passengers.seatsRequired) * 10n + BigInt(passengers.infants);
  const infantFare = Number(`${mantissa}e${scale}`);
  const totalFare = Number(`${mantissa * passengerTenths}e${scale}`);
  if (!Number.isFinite(totalFare)) {
    throw new InternalServerErrorException(
      'Flight fare exceeds the supported range',
    );
  }
  return { infantFare, totalFare };
}
