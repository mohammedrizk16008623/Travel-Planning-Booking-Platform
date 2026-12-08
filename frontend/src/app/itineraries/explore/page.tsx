import { redirect } from "next/navigation";
import { Suspense } from "react";

import { ItineraryCard } from "@/features/itineraries/components/ItineraryCard";
import { Pagination, pageFrom, param } from "@/features/itineraries/components/Pagination";
import { Loading, Problem } from "@/features/itineraries/components/States";
import { namer } from "@/features/itineraries/format";
import { loadReference } from "@/features/itineraries/server";
import type { ItineraryPage } from "@/features/itineraries/types";
import { ui } from "@/features/itineraries/ui";
import { errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Explore trips" };

const FILTERS = ["q", "country", "city", "minDays", "maxDays"] as const;

/**
 * ITN-21: search the trips travellers have made public, by a keyword (title,
 * country or city), and filter by country, city and length. Open to guests.
 */
export default function ExplorePage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading />}>
        <Explore searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Explore({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const page = pageFrom(params.page);
  const filters = Object.fromEntries(FILTERS.map((key) => [key, param(params[key]).trim()]).filter(([, value]) => value)) as Record<string, string>;

  // The form (a plain GET, so it works without JavaScript) sends every
  // field, filled or not: drop the empty ones from the address.
  if (FILTERS.some((key) => key in params && !filters[key])) {
    const clean = new URLSearchParams({ ...filters, ...(page > 1 && { page: String(page) }) });
    redirect(clean.size ? `/itineraries/explore?${clean}` : "/itineraries/explore");
  }

  let reference;
  try {
    reference = await loadReference();
  } catch (error) {
    return <Problem message={errorMessage(error)} />;
  }
  const names = namer(reference.countries, reference.cities);

  let results: ItineraryPage | null = null;
  let error: string | null = null;
  try {
    results = await serverApi<ItineraryPage>(`/itineraries/public/search?${new URLSearchParams({ ...filters, page: String(page) })}`);
  } catch (cause) {
    error = errorMessage(cause);
  }

  return (
    <>
      <div className="panel mb-10 p-6 sm:p-8">
        <p className={ui.label}>Explore</p>
        <h1 className={ui.title}>Trips other travellers made public</h1>
        <p className={`${ui.muted} mt-2 max-w-xl`}>Open one to read it day by day, then copy it to make it your own.</p>

        <form method="get" action="/itineraries/explore" className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_6rem_6rem_auto] lg:items-end">
          <div>
            <label htmlFor="explore-q" className={ui.label}>
              Search
            </label>
            <input id="explore-q" name="q" className={ui.input} defaultValue={filters.q ?? ""} maxLength={100} placeholder="Paris, Japan, honeymoon…" />
          </div>
          <div>
            <label htmlFor="explore-country" className={ui.label}>
              Country
            </label>
            <select id="explore-country" name="country" className={ui.input} defaultValue={filters.country ?? ""}>
              <option value="">Any</option>
              {reference.countries.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="explore-city" className={ui.label}>
              City
            </label>
            <select id="explore-city" name="city" className={ui.input} defaultValue={filters.city ?? ""}>
              <option value="">Any</option>
              {reference.cities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="explore-min" className={ui.label}>
              Min days
            </label>
            <input id="explore-min" name="minDays" type="number" min="0" max="60" className={ui.input} defaultValue={filters.minDays ?? ""} />
          </div>
          <div>
            <label htmlFor="explore-max" className={ui.label}>
              Max days
            </label>
            <input id="explore-max" name="maxDays" type="number" min="0" max="60" className={ui.input} defaultValue={filters.maxDays ?? ""} />
          </div>
          <button type="submit" className={`${ui.primary} justify-self-start`}>
            <span>Search</span>
          </button>
        </form>
      </div>

      {error && <Problem message={error} />}
      {results &&
        (results.items.length === 0 ? (
          <div className="panel p-8 text-center">
            <p className="font-display text-lg font-bold italic text-navy">No public trips match.</p>
            <p className={`${ui.muted} mt-1`}>Try a different word, or fewer filters.</p>
          </div>
        ) : (
          <>
            <p className={`${ui.muted} mb-4`}>{results.total === 1 ? "1 trip" : `${results.total} trips`}</p>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {results.items.map((itinerary) => (
                <li key={itinerary.id}>
                  <ItineraryCard itinerary={itinerary} href={`/itineraries/public/${itinerary.id}`} countryName={names.country} showVisibility={false} />
                </li>
              ))}
            </ul>
            <Pagination path="/itineraries/explore" params={filters} page={results.page} totalPages={results.totalPages} />
          </>
        ))}
    </>
  );
}
