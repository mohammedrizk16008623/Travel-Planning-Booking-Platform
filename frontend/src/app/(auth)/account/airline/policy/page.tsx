import { Suspense } from "react";

import { PolicyForm } from "@/features/flight-bookings/airline/PolicyForm";
import { AirlineWorkspace } from "@/features/flight-bookings/airline/workspace";
import { Loading } from "@/features/flight-bookings/components/parts";
import { ui } from "@/features/flight-bookings/ui";

export const metadata = { title: "Cancellation policy" };

/** FLT-09: the airline's cancellation refund tiers. */
export default function Page() {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading label="Loading the policy" />}>
        <AirlineWorkspace tab="/policy" title="How much passengers get back when they cancel, by days left before departure.">
          {(airline) => <PolicyForm airlineId={airline.id} tiers={airline.cancellationPolicy?.tiers ?? []} />}
        </AirlineWorkspace>
      </Suspense>
    </main>
  );
}
