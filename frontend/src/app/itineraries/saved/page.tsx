import Link from "next/link";
import { Suspense } from "react";

import { Pagination, pageFrom, param } from "@/features/itineraries/components/Pagination";
import { SavedItem } from "@/features/itineraries/components/SavedItem";
import { Loading, Problem } from "@/features/itineraries/components/States";
import { namer } from "@/features/itineraries/format";
import { loadReference } from "@/features/itineraries/server";
import type { FavouritePage } from "@/features/itineraries/types";
import { ui } from "@/features/itineraries/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Saved" };

const FILTERS = [
  ["", "All"],
  ["itinerary", "Trips"],
  ["hotel", "Hotels"],
] as const;

/** BON-02: my favourite public itineraries and hotels, newest first */
export default function SavedPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading />}>
        <Saved searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Saved({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const page = pageFrom(params.page);
  const kind = param(params.type);
  const filter = kind === "hotel" || kind === "itinerary" ? kind : "";
  const query = new URLSearchParams({ page: String(page), ...(filter && { type: filter }) });
  await requireUser(`/itineraries/saved?${query}`, ["user"]);

  let list: FavouritePage;
  let reference;
  try {
    [list, reference] = await Promise.all([serverApi<FavouritePage>(`/favourites?${query}`), loadReference()]);
  } catch (error) {
    return <Problem message={errorMessage(error)} />;
  }
  const names = namer(reference.countries, reference.cities);

  return (
    <>
      <div className="panel mb-10 p-6 sm:p-8">
        <p className={ui.label}>Saved</p>
        <h1 className={ui.title}>Your favourites</h1>
        <p className={`${ui.muted} mt-2 max-w-xl`}>Public trips and hotels you saved to come back to.</p>
      </div>

      <div className="mb-6 flex flex-wrap items-center gap-4" role="group" aria-label="Show">
        {FILTERS.map(([value, label]) => (
          <Link
            key={label}
            href={value ? `/itineraries/saved?type=${value}` : "/itineraries/saved"}
            aria-current={filter === value ? "page" : undefined}
            className={`text-xs font-bold uppercase tracking-[0.14em] ${filter === value ? "border-b-2 border-magenta text-navy" : "text-navy/55 hover:text-navy"}`}
          >
            {label}
          </Link>
        ))}
        <span className={`${ui.muted} ml-auto`}>{list.meta.totalItems} saved</span>
      </div>

      {list.items.length === 0 ? (
        <div className="panel p-8 text-center">
          <p className="font-display text-lg font-bold italic text-navy">Nothing saved yet.</p>
          <p className={`${ui.muted} mt-2`}>
            Save a trip from{" "}
            <Link href="/itineraries/explore" className="font-semibold text-magenta underline underline-offset-4">
              Explore
            </Link>
            , or a hotel when you look for one from your trip.
          </p>
        </div>
      ) : (
        <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {list.items.map((item) => (
            <li key={`${item.type}:${item.id}`}>
              <SavedItem
                item={item}
                place={
                  item.hotel
                    ? names.city(item.hotel.cityId)
                    : item.itinerary
                      ? item.itinerary.countries.map(names.country).join(", ")
                      : ""
                }
              />
            </li>
          ))}
        </ul>
      )}
      <Pagination path="/itineraries/saved" params={filter ? { type: filter } : {}} page={list.meta.page} totalPages={list.meta.totalPages} />
    </>
  );
}
