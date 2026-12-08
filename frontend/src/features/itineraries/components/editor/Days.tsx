"use client";

import { useState } from "react";

import { longDate, money, plural } from "../../format";
import { MAX_DAYS, type BudgetSummary, type CityGroup, type ItineraryDetail } from "../../types";
import { ui } from "../../ui";
import { DayCard, DayForm, type DayContext } from "./DayCard";
import { HotelFinder } from "./HotelFinder";

/**
 * The trip's days, shown in city groups (ITN-09: consecutive days in the
 * same city, with the group's day count and budget subtotal), and adding a
 * day (ITN-05).
 */
export function Days({
  itinerary,
  context,
  summary,
}: {
  itinerary: ItineraryDetail;
  context: Omit<DayContext, "itineraryId" | "dayCount">;
  summary: BudgetSummary | null;
}) {
  const full: DayContext = { ...context, itineraryId: itinerary.id, dayCount: itinerary.dayCount };
  const cityName = (id: string) => context.cities.find((c) => c.id === id)?.name ?? id;
  const daysById = new Map(itinerary.days.map((d) => [d.id, d]));

  return (
    <div className="flex flex-col gap-8">
      {itinerary.cityGroups.length === 0 && (
        <div className="panel p-6 text-center">
          <p className="font-display text-lg font-bold italic text-navy">No days yet.</p>
          <p className={`${ui.muted} mt-1`}>Add the first day below: day 1 is {longDate(itinerary.startDate)}.</p>
        </div>
      )}

      {itinerary.cityGroups.map((group) => (
        <section key={group.firstDayNumber} aria-label={`${cityName(group.cityId)}, ${groupDays(group)}`}>
          <GroupHeader
            itineraryId={itinerary.id}
            group={group}
            cityName={cityName(group.cityId)}
            subtotal={summary?.byCityGroup.find((g) => g.firstDayNumber === group.firstDayNumber)?.subtotal}
            currency={summary?.currency}
          />
          <div className="mt-4 flex flex-col gap-5">
            {group.dayIds.map((dayId) => {
              const day = daysById.get(dayId);
              return day ? <DayCard key={day.id} day={day} context={full} /> : null;
            })}
          </div>
        </section>
      ))}

      <section className="panel border-dashed p-5" aria-label="Add a day">
        <h3 className={ui.subtitle}>Add a day</h3>
        {itinerary.dayCount >= MAX_DAYS ? (
          <p className={`${ui.muted} mt-2`}>A trip can have at most {MAX_DAYS} days.</p>
        ) : (
          <div className="mt-3">
            <DayForm context={full} />
          </div>
        )}
      </section>
    </div>
  );
}

function groupDays(group: CityGroup) {
  return group.firstDayNumber === group.lastDayNumber ? `day ${group.firstDayNumber}` : `days ${group.firstDayNumber}–${group.lastDayNumber}`;
}

function GroupHeader({
  itineraryId,
  group,
  cityName,
  subtotal,
  currency,
}: {
  itineraryId: string;
  group: CityGroup;
  cityName: string;
  subtotal?: number;
  currency?: string;
}) {
  const [finding, setFinding] = useState(false);
  return (
    <div className="border-b-[1.5px] border-navy pb-3">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <h2 className="font-display text-3xl font-extrabold italic tracking-[-0.04em] text-navy">{cityName}</h2>
        <p className="pb-1 text-xs font-bold uppercase tracking-[0.14em] text-navy/60">
          {groupDays(group)} · {plural(group.dayCount, "day")}
          {subtotal !== undefined && currency && <> · {money(subtotal, currency)}</>}
        </p>
        <button type="button" className={`${ui.ghost} ml-auto`} onClick={() => setFinding((f) => !f)} aria-expanded={finding}>
          {finding ? "Close hotels" : "Find a hotel"}
        </button>
      </div>
      {finding && <HotelFinder itineraryId={itineraryId} group={group} cityName={cityName} />}
    </div>
  );
}
