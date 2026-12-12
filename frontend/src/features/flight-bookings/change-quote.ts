import type { BookedPassenger, SearchFlight } from "./types";

const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100);

/** FLT-27. The booking service rounds fare and baggage separately. */
export function changeQuote(
  cabin: SearchFlight["cabins"][number],
  passengers: Pick<BookedPassenger, "extraBags" | "extraBagsWeightKg">[],
  paid: number,
) {
  const { extraBagPrice, maxExtraBags, maxKgPerBag } = cabin.baggage;
  const extraBags = passengers.reduce((sum, p) => sum + p.extraBags, 0);
  const difference = (cents(cabin.totalFare) + cents(extraBags * extraBagPrice) - cents(paid)) / 100;
  const blocked = passengers.some((p) => p.extraBags > maxExtraBags)
    ? `This cabin allows only ${maxExtraBags} extra bags per passenger.`
    : passengers.some((p) => (p.extraBagsWeightKg ?? 0) > p.extraBags * maxKgPerBag)
      ? `Your extra bags exceed the new limit of ${maxKgPerBag} kg per bag.`
      : undefined;
  return { difference, blocked };
}
