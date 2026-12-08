import Link from "next/link";
import { Suspense } from "react";

import { ItineraryCard } from "@/features/itineraries/components/ItineraryCard";
import { Pagination, pageFrom, param } from "@/features/itineraries/components/Pagination";
import { Loading } from "@/features/itineraries/components/States";
import { namer } from "@/features/itineraries/format";
import { loadReference } from "@/features/itineraries/server";
import type { ItineraryPage } from "@/features/itineraries/types";
import { ui } from "@/features/itineraries/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "My trips" };

const FILTERS = [
  ["", "All"],
  ["private", "Private"],
  ["public", "Public"],
] as const;

/** ITN-03: my itineraries, most recently updated first */
export default function MyItinerariesPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading />}>
        <MyItineraries searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function MyItineraries({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const page = pageFrom(params.page);
  const visibility = param(params.visibility);
  const filter = visibility === "private" || visibility === "public" ? visibility : "";
  const query = new URLSearchParams({ page: String(page), ...(filter && { visibility: filter }) });
  await requireUser(`/itineraries?${query}`, ["user"]);

  let list: ItineraryPage;
  let names;
  try {
    const [result, reference] = await Promise.all([serverApi<ItineraryPage>(`/itineraries?${query}`), loadReference()]);
    list = result;
    names = namer(reference.countries, reference.cities);
  } catch (error) {
    return (
      <p role="alert" className={ui.error}>
        {errorMessage(error)}
      </p>
    );
  }

  return (
    <>
      <div className="panel mb-10 flex flex-wrap items-end justify-between gap-6 p-6 sm:p-8">
        <div>
          <p className={ui.label}>Plan</p>
          <h1 className={ui.title}>My trips</h1>
          <p className={`${ui.muted} mt-2 max-w-xl`}>
            Lay out a trip day by day: the cities, what you will do, and what it will cost.
          </p>
        </div>
        <Link href="/itineraries/new" className={ui.primary}>
          <span>New trip</span>
        </Link>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-4" role="group" aria-label="Show">
        {FILTERS.map(([value, label]) => (
          <Link
            key={label}
            href={value ? `/itineraries?visibility=${value}` : "/itineraries"}
            aria-current={filter === value ? "page" : undefined}
            className={`text-xs font-bold uppercase tracking-[0.14em] ${filter === value ? "border-b-2 border-magenta text-navy" : "text-navy/55 hover:text-navy"}`}
          >
            {label}
          </Link>
        ))}
        <span className={`${ui.muted} ml-auto`}>{list.total} in all</span>
      </div>

      {list.items.length === 0 ? (
        <div className="panel p-8 text-center">
          <p className="font-display text-lg font-bold italic text-navy">
            {filter ? `No ${filter} trips yet.` : "No trips yet."}
          </p>
          <p className={`${ui.muted} mt-2`}>
            Start one from scratch, or{" "}
            <Link href="/itineraries/explore" className="font-semibold text-magenta underline underline-offset-4">
              copy a public trip
            </Link>{" "}
            and make it yours.
          </p>
        </div>
      ) : (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {list.items.map((itinerary) => (
            <li key={itinerary.id}>
              <ItineraryCard itinerary={itinerary} href={`/itineraries/${itinerary.id}`} countryName={names.country} />
            </li>
          ))}
        </ul>
      )}
      <Pagination path="/itineraries" params={filter ? { visibility: filter } : {}} page={list.page} totalPages={list.totalPages} />
    </>
  );
}
