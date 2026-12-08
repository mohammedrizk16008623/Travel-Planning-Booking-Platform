"use client";

import { usePathname, useRouter } from "next/navigation";
import { useId, useTransition } from "react";

import { longDate, money } from "../../format";
import { SUMMARY_CATEGORIES, type BudgetSummary, type City } from "../../types";
import { ui } from "../../ui";

/**
 * ITN-14 / ITN-18: the trip's total, by category and by day, in one
 * currency (the traveller's preferred one unless they pick another), with
 * the date of the exchange rates used. Booked flights and hotels (ITN-27)
 * are kept apart, in the platform currency, as the backend sends them.
 */
export function BudgetSummaryPanel({
  summary,
  error,
  currencies,
  cities,
}: {
  summary: BudgetSummary | null;
  error: string | null;
  currencies: string[];
  cities: City[];
}) {
  const cityName = (cityId: string) => cities.find((c) => c.id === cityId)?.name ?? cityId;
  const id = useId();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();

  return (
    <section className="panel p-5" aria-labelledby={`${id}-title`} aria-busy={pending}>
      <div className="flex items-end justify-between gap-3">
        <h2 id={`${id}-title`} className={ui.subtitle}>
          Budget
        </h2>
        <div>
          <label htmlFor={`${id}-currency`} className="sr-only">
            Show in
          </label>
          <select
            id={`${id}-currency`}
            className="border-[1.5px] border-navy bg-cream-light px-2 py-1 font-display text-sm font-bold text-navy"
            value={summary?.currency ?? ""}
            onChange={(e) => startTransition(() => router.push(`${pathname}?currency=${e.target.value}`, { scroll: false }))}
          >
            {!summary && <option value="">Currency</option>}
            {currencies.map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <p role="alert" className={`${ui.error} mt-4`}>
          {error}
        </p>
      )}

      {summary && (
        <div className={pending ? "opacity-60" : undefined}>
          <p className="mt-4 font-display text-4xl font-extrabold italic tracking-[-0.04em] text-navy">{money(summary.total, summary.currency)}</p>
          <dl className="mt-4 flex flex-col gap-1.5 text-sm">
            {SUMMARY_CATEGORIES.map(([category, label]) => (
              <div key={category} className="flex justify-between gap-3 border-b border-dashed border-navy/20 pb-1">
                <dt className="text-navy/70">{label}</dt>
                <dd className="font-semibold text-navy">{money(summary.byCategory[category], summary.currency)}</dd>
              </div>
            ))}
          </dl>

          {summary.byCityGroup.length > 0 && (
            <>
              <h3 className={`${ui.label} mt-5`}>By city</h3>
              <ul className="mt-2 flex flex-col gap-1 text-sm">
                {summary.byCityGroup.map((group) => (
                  <li key={group.firstDayNumber} className="flex justify-between gap-3">
                    <span className="text-navy">
                      {cityName(group.cityId)}{" "}
                      <span className="text-navy/55">
                        {group.firstDayNumber === group.lastDayNumber ? `day ${group.firstDayNumber}` : `days ${group.firstDayNumber}–${group.lastDayNumber}`}
                      </span>
                    </span>
                    <span className="font-semibold text-navy">{money(group.subtotal, summary.currency)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {summary.byDay.length > 0 && (
            <details className="group mt-4 text-sm">
              <summary className={`${ui.label} flex cursor-pointer list-none items-center gap-1.5 [&::-webkit-details-marker]:hidden`}>
                <span aria-hidden="true" className="inline-block text-navy transition-transform group-open:rotate-90">
                  ▸
                </span>
                By day
              </summary>
              <ul className="mt-2 flex flex-col gap-1">
                {summary.byDay.map((day) => (
                  <li key={day.dayId} className="flex justify-between gap-3">
                    <span className="text-navy">
                      Day {day.dayNumber} <span className="text-navy/55">{cityName(day.cityId)}</span>
                    </span>
                    <span className="font-semibold text-navy">{money(day.total, summary.currency)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {summary.bookings.total > 0 && (
            <p className="mt-4 border-t-[1.5px] border-navy pt-3 text-sm text-navy">
              Plus bookings: <strong>{money(summary.bookings.total, summary.bookings.currency)}</strong>
              <span className="block text-xs text-navy/60">Booked prices stay in {summary.bookings.currency} and are not converted.</span>
            </p>
          )}

          <p className="mt-4 text-xs text-navy/60">
            {summary.exchangeRates ? (
              <>
                Converted with {summary.exchangeRates.provider} rates of {longDate(summary.exchangeRates.rateDate.slice(0, 10))}
                {summary.exchangeRates.stale && " (the latest saved rates: the rate service did not answer)"}.
              </>
            ) : (
              "Every amount is already in this currency."
            )}
          </p>
        </div>
      )}
    </section>
  );
}
