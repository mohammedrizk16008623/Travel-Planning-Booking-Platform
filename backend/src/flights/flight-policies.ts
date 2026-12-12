import type { Airline } from '../airlines/schemas/airline.schema';
import type { CabinInventory } from './schemas/cabin-inventory.schema';

// Search quotes and the booking snapshot must agree, including airlines
// that have no policy for extra bags or refunds.
export function baggageRules(
  cabin: Pick<CabinInventory, 'freeBaggageAllowance' | 'maxWeightPerBagKg'>,
  policy?: Airline['baggagePolicy'],
) {
  return {
    includedBags: cabin.freeBaggageAllowance,
    maxKgPerBag: cabin.maxWeightPerBagKg,
    extraBagPrice: policy?.extraBagPrice ?? 0,
    maxExtraBags: policy?.maxExtraBagsPerPassenger ?? 0,
  };
}

export function cancellationTiers(policy?: Airline['cancellationPolicy']) {
  return (policy?.tiers ?? [])
    .map(({ daysBeforeDeparture, refundPercentage }) => ({
      hoursBeforeDeparture: daysBeforeDeparture * 24,
      refundPercentage,
    }))
    .sort((a, b) => b.hoursBeforeDeparture - a.hoursBeforeDeparture);
}
