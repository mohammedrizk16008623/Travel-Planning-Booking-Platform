import Link from "next/link";
import { Suspense } from "react";

import { SectionMark } from "@/features/itineraries/components/Frame";
import { Loading, Problem } from "@/features/itineraries/components/States";
import { param } from "@/features/itineraries/components/Pagination";
import { BudgetSummaryPanel } from "@/features/itineraries/components/editor/BudgetSummaryPanel";
import { Days } from "@/features/itineraries/components/editor/Days";
import { FlightFinder } from "@/features/itineraries/components/editor/FlightFinder";
import { ItineraryHeader } from "@/features/itineraries/components/editor/ItineraryHeader";
import { currenciesOf, namer } from "@/features/itineraries/format";
import { loadReference } from "@/features/itineraries/server";
import type { BudgetSummary, ItineraryDetail } from "@/features/itineraries/types";
import { ui } from "@/features/itineraries/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Trip" };

type Params = Promise<{ id: string }>;

/**
 * One of my itineraries (ITN-03) and everything that changes it: days
 * (ITN-05 to ITN-09), activities (ITN-10, ITN-12), costs (ITN-14, ITN-16),
 * the budget in my currency (ITN-18), visibility (ITN-20), and hotels and
 * flights for it (ITN-25, ITN-26).
 */
export default function ItineraryPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Link href="/itineraries" className={`${ui.ghost} mb-6`}>
        ← My trips
      </Link>
      <Suspense fallback={<Loading label="Loading your trip…" />}>
        <Itinerary params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Itinerary({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const user = await requireUser(`/itineraries/${id}`, ["user"]);
  const currency = param(query.currency);
  const path = `/itineraries/${encodeURIComponent(id)}`;

  let itinerary: ItineraryDetail;
  let reference;
  try {
    [itinerary, reference] = await Promise.all([serverApi<ItineraryDetail>(path), loadReference()]);
  } catch (error) {
    return <Problem message={errorMessage(error)} />;
  }

  // The budget is shown on its own: when it cannot be worked out (say, no
  // exchange rates yet), the rest of the trip still works
  let summary: BudgetSummary | null = null;
  let summaryError: string | null = null;
  try {
    summary = await serverApi<BudgetSummary>(`${path}/budget-summary${currency ? `?currency=${encodeURIComponent(currency)}` : ""}`);
  } catch (error) {
    summaryError = errorMessage(error);
  }

  const names = namer(reference.countries, reference.cities);
  const currencies = currenciesOf(reference.countries);
  const defaultCurrency = summary?.currency ?? user.preferredCurrency ?? currencies[0] ?? "EGP";
  const firstDay = itinerary.days[0];

  return (
    <div className="flex flex-col gap-10">
      <ItineraryHeader itinerary={itinerary} countries={reference.countries} />
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div>
          <SectionMark number="01">Day by day</SectionMark>
          <Days
            itinerary={itinerary}
            summary={summary}
            context={{ cities: reference.cities, tripCountries: itinerary.countries, currencies, defaultCurrency }}
          />
        </div>
        <aside className="flex flex-col gap-6">
          <SectionMark number="02">The numbers</SectionMark>
          <BudgetSummaryPanel summary={summary} error={summaryError} currencies={currencies} cities={reference.cities} />
          {firstDay && (
            <FlightFinder itineraryId={itinerary.id} firstCity={names.city(firstDay.cityId)} firstCityId={firstDay.cityId} startDate={itinerary.startDate} endDate={itinerary.endDate} />
          )}
        </aside>
      </div>
    </div>
  );
}
