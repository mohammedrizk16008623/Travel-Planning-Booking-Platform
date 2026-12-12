import { money, plural } from "../format";
import type { BaggageRules, CancellationTier } from "../types";
import { TierTable } from "./parts";

/** PAY-02. Before acceptance show the quote, then the held change's snapshot. */
export function ChangePolicies({ baggage, tiers, currency }: {
  baggage: BaggageRules;
  tiers: CancellationTier[];
  currency: string;
}) {
  return (
    <div className="space-y-2 text-sm">
      <h3 className="font-bold">Baggage per passenger</h3>
      <p>
        {plural(baggage.includedBags, "bag")} included. Each bag can weigh up to {baggage.maxKgPerBag} kg.{" "}
        {baggage.maxExtraBags > 0
          ? `Up to ${plural(baggage.maxExtraBags, "extra bag")} at ${money(baggage.extraBagPrice, currency)} each.`
          : "No extra bags allowed."}
      </p>
      <p>Infants travel without a separate baggage allowance.</p>
      <h3 className="font-bold">Cancellation refunds</h3>
      <TierTable tiers={tiers} />
    </div>
  );
}
