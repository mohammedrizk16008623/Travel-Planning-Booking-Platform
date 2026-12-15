import Link from "next/link";
import { Suspense } from "react";

import { CloneButton } from "@/features/itineraries/components/CloneButton";
import { FavouriteButton } from "@/features/itineraries/components/FavouriteButton";
import { SectionMark } from "@/features/itineraries/components/Frame";
import { Loading, Problem } from "@/features/itineraries/components/States";
import { dateRange, longDate, money, namer, plural } from "@/features/itineraries/format";
import { loadReference, optionalUser, savedIds } from "@/features/itineraries/server";
import { BUDGET_CATEGORIES, SUMMARY_CATEGORIES, TRANSPORT_MODES, type Day, type PublicItinerary } from "@/features/itineraries/types";
import { ui } from "@/features/itineraries/ui";
import { errorMessage } from "@/features/platform/errors";
import { loginUrl } from "@/features/platform/navigation";
import { ModerateLink } from "@/features/blog/components/ModerateLink";
import { ReportButton } from "@/features/blog/components/ReportButton";
import { serverApi } from "@/features/platform/server";

export const metadata = { title: "Public trip" };

type Params = Promise<{ id: string }>;
const categoryName = new Map(BUDGET_CATEGORIES);
const modeName = new Map(TRANSPORT_MODES);

/** ITN-21: a public trip, read-only, with its author; travellers can copy it */
export default function PublicItineraryPage({ params }: { params: Params }) {
  return (
    <main className={ui.page}>
      <Link href="/itineraries/explore" className={`${ui.ghost} mb-6`}>
        ← Explore
      </Link>
      <Suspense fallback={<Loading label="Loading the trip…" />}>
        <PublicItineraryView params={params} />
      </Suspense>
    </main>
  );
}

async function PublicItineraryView({ params }: { params: Params }) {
  const { id } = await params;
  let itinerary: PublicItinerary;
  let reference;
  try {
    [itinerary, reference] = await Promise.all([serverApi<PublicItinerary>(`/itineraries/public/${encodeURIComponent(id)}`), loadReference()]);
  } catch (error) {
    return <Problem message={errorMessage(error)} />;
  }
  const user = await optionalUser();
  const names = namer(reference.countries, reference.cities);
  const mine = user?.id === itinerary.author.id;
  // BON-02: travellers can save other people's public trips; whether this one is saved
  // comes from their favourites list (left unknown if it cannot be read)
  let saved: boolean | null = null;
  if (user?.role === "user" && !mine) {
    try {
      saved = (await savedIds("itinerary")).has(itinerary.id);
    } catch {
      saved = null;
    }
  }

  return (
    <div className="flex flex-col gap-10">
      <section className="panel p-6 sm:p-8">
        <p className={ui.label}>A trip by {itinerary.author.name}</p>
        <h1 className={ui.title}>{itinerary.title}</h1>
        <ul className="mt-4 flex flex-wrap gap-1.5">
          {itinerary.countries.map((code) => (
            <li key={code} className={ui.chip}>
              <span className="italic">{code}</span> {names.country(code)}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm font-semibold text-navy">
          {dateRange(itinerary.startDate, itinerary.endDate)} · {plural(itinerary.dayCount, "day")}
        </p>
        {itinerary.clonedFrom && <p className={`${ui.muted} mt-1`}>Based on a trip by {itinerary.clonedFrom.authorName}</p>}

        <div className="mt-6 flex flex-wrap items-start gap-x-8 gap-y-4">
          {mine ? (
            <Link href={`/itineraries/${itinerary.id}`} className={ui.primary}>
              <span>Edit your trip</span>
            </Link>
          ) : user?.role === "user" ? (
            <div className="max-w-md">
              <CloneButton itineraryId={itinerary.id} />
              <p className={`${ui.muted} mt-3`}>You get a private copy with every day, activity and cost. Changing it never changes this one.</p>
            </div>
          ) : user ? (
            <p className={ui.muted}>Only travellers can copy trips.</p>
          ) : (
            <Link href={loginUrl(`/itineraries/public/${itinerary.id}`)} className={ui.primary}>
              <span>Log in to copy or save it</span>
            </Link>
          )}
          {saved !== null && <FavouriteButton type="itinerary" id={itinerary.id} saved={saved} />}
          {/* GEN-09: anyone signed in, but the author, can report the trip */}
          {user?.role === "user" && !mine && <ReportButton contentType="itinerary" contentId={itinerary.id} />}
          {user?.role === "admin" && <ModerateLink contentType="itinerary" contentId={itinerary.id} />}
        </div>
      </section>

      <div>
        <SectionMark number="01">Day by day</SectionMark>
        <div className="flex flex-col gap-8">
          {itinerary.cityGroups.map((group) => (
            <section key={group.firstDayNumber}>
              <h2 className="border-b-[1.5px] border-navy pb-2 font-display text-3xl font-extrabold italic tracking-[-0.04em] text-navy">
                {names.city(group.cityId)}{" "}
                <span className="font-body text-xs font-bold not-italic tracking-[0.14em] text-navy/60 uppercase">{plural(group.dayCount, "day")}</span>
              </h2>
              <div className="mt-4 flex flex-col gap-5">
                {group.dayIds.map((dayId) => {
                  const day = itinerary.days.find((d) => d.id === dayId);
                  return day ? <ReadOnlyDay key={day.id} day={day} cityName={names.city} /> : null;
                })}
              </div>
            </section>
          ))}
          {itinerary.days.length === 0 && <p className={ui.muted}>This trip has no days yet.</p>}
        </div>
      </div>

      <TripBudget days={itinerary.days} />
    </div>
  );
}

/**
 * ITN-21: what the whole trip costs, by category. Amounts stay in the
 * currency their author wrote them in, one column for each.
 */
function TripBudget({ days }: { days: Day[] }) {
  const totals = new Map<string, Map<string, number>>();
  const add = (category: string, amount: number, currency: string) => {
    const row = totals.get(category) ?? new Map<string, number>();
    row.set(currency, (row.get(currency) ?? 0) + amount);
    totals.set(category, row);
  };
  for (const day of days) {
    for (const entry of day.budgetEntries) add(entry.category, entry.amount, entry.currency);
    for (const activity of day.activities) if (activity.cost) add("activities", activity.cost.amount, activity.cost.currency);
    for (const cost of day.transportCosts) add("intercity_transport", cost.amount, cost.currency);
  }
  const currencies = [...new Set([...totals.values()].flatMap((row) => [...row.keys()]))].sort();
  if (currencies.length === 0) return null;
  const sum = (currency: string) => [...totals.values()].reduce((all, row) => all + (row.get(currency) ?? 0), 0);

  return (
    <div>
      <SectionMark number="02">The numbers</SectionMark>
      <section className="panel max-w-xl p-5">
        <h2 className={ui.subtitle}>Budget</h2>
        <p className="mt-2 font-display text-3xl font-extrabold italic tracking-[-0.04em] text-navy">
          {currencies.map((currency) => money(sum(currency), currency)).join(" + ")}
        </p>
        <dl className="mt-4 flex flex-col gap-1.5 text-sm">
          {SUMMARY_CATEGORIES.filter(([category]) => totals.has(category)).map(([category, label]) => (
            <div key={category} className="flex justify-between gap-3 border-b border-dashed border-navy/20 pb-1">
              <dt className="text-navy/70">{label}</dt>
              <dd className="font-semibold text-navy">{[...totals.get(category)!].map(([currency, amount]) => money(amount, currency)).join(" + ")}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

function ReadOnlyDay({ day, cityName }: { day: Day; cityName: (id: string) => string }) {
  return (
    <article className="panel p-5">
      <h3 className="font-display text-2xl font-extrabold italic tracking-[-0.035em] text-magenta">Day {day.dayNumber}</h3>
      <p className="text-sm font-semibold text-navy">
        {longDate(day.date)} · <span className={ui.chip}>{cityName(day.cityId)}</span>
      </p>
      {day.notes && <p className="mt-3 whitespace-pre-line text-sm text-navy/80">{day.notes}</p>}

      {day.activities.length > 0 && (
        <section className="mt-4">
          <h4 className={ui.label}>Activities</h4>
          <ul className="mt-2 flex flex-col gap-3">
            {day.activities.map((activity) => (
              <li key={activity.id} className="border-[1.5px] border-navy/20 bg-cream-light/70 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-display font-bold text-navy">
                    {activity.time && <span className="mr-2 font-mono text-sm text-magenta">{activity.time}</span>}
                    {activity.name}
                  </p>
                  {activity.cost && <span className="text-sm font-semibold text-navy">{money(activity.cost.amount, activity.cost.currency)}</span>}
                </div>
                {activity.description && <p className="mt-1 whitespace-pre-line text-sm text-navy/75">{activity.description}</p>}
                {activity.images.length > 0 && (
                  <ul className="mt-2 flex flex-wrap gap-2">
                    {activity.images.map((image) => (
                      <li key={image.id}>
                        {/* eslint-disable-next-line @next/next/no-img-element -- served by the API */}
                        <img src={image.url} alt={`Picture of ${activity.name}`} className="h-24 w-32 border-[1.5px] border-navy object-cover" />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {(day.budgetEntries.length > 0 || day.transportCosts.length > 0) && (
        <section className="mt-4">
          <h4 className={ui.label}>Budget</h4>
          <ul className="mt-2 flex flex-col gap-1.5 text-sm">
            {day.budgetEntries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap gap-x-3 border-b border-dashed border-navy/20 pb-1">
                <span className="font-semibold text-navy">{categoryName.get(entry.category) ?? entry.category}</span>
                {entry.note && <span className="text-navy/60">{entry.note}</span>}
                <span className="ml-auto font-semibold text-navy">{money(entry.amount, entry.currency)}</span>
              </li>
            ))}
            {day.transportCosts.map((cost) => (
              <li key={cost.id} className="flex flex-wrap gap-x-3 border-b border-dashed border-navy/20 pb-1">
                <span className="font-semibold text-navy">
                  {modeName.get(cost.mode) ?? cost.mode}: {cityName(cost.fromCityId)} → {cityName(cost.toCityId)}
                </span>
                {cost.note && <span className="text-navy/60">{cost.note}</span>}
                <span className="ml-auto font-semibold text-navy">{money(cost.amount, cost.currency)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
