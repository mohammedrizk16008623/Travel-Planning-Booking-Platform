"use client";

import { useId, useState, type FormEvent } from "react";

import { api } from "../../client";
import { longDate } from "../../format";
import type { City, Day } from "../../types";
import { ui } from "../../ui";
import { useAction } from "../../useAction";
import { ConfirmDialog } from "../ConfirmDialog";
import { Activities } from "./Activities";
import { BudgetEntries, TransportCosts } from "./Costs";
import { Alert, CitySelect, Field } from "./fields";
import { DayBookings } from "./LinkBooking";

export type DayContext = {
  itineraryId: string;
  dayCount: number;
  cities: City[];
  tripCountries: string[];
  currencies: string[];
  defaultCurrency: string;
};

/**
 * One day (ITN-05): its number and date (both from the backend: they follow
 * from the start date and the day's place), city and notes, and what is
 * planned and spent on it. Moving or deleting a day renumbers the others
 * and recalculates dates and totals (ITN-07, ITN-08).
 */
export function DayCard({ day, context }: { day: Day; context: DayContext }) {
  const { itineraryId, dayCount, cities } = context;
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const move = useAction();
  const remove = useAction();
  const cityName = cities.find((c) => c.id === day.cityId)?.name ?? day.cityId;

  const moveTo = (newPosition: number) =>
    move.run(() => api(`/itineraries/${itineraryId}/days/reorder`, { method: "PATCH", body: { dayId: day.id, newPosition } }));

  return (
    <article className="panel p-5" aria-labelledby={`day-${day.id}`}>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id={`day-${day.id}`} className="font-display text-2xl font-extrabold italic tracking-[-0.035em] text-magenta">
            Day {day.dayNumber}
          </h3>
          <p className="text-sm font-semibold text-navy">
            {longDate(day.date)} · <span className={ui.chip}>{cityName}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" className={ui.link} disabled={move.busy || day.dayNumber === 1} onClick={() => moveTo(day.dayNumber - 1)} aria-label={`Move day ${day.dayNumber} earlier`}>
            ↑ Earlier
          </button>
          <button type="button" className={ui.link} disabled={move.busy || day.dayNumber === dayCount} onClick={() => moveTo(day.dayNumber + 1)} aria-label={`Move day ${day.dayNumber} later`}>
            ↓ Later
          </button>
          <button type="button" className={ui.link} onClick={() => setEditing((e) => !e)}>
            {editing ? "Close" : "Edit day"}
          </button>
          <button type="button" className={ui.link} onClick={() => setConfirming(true)}>
            Delete
          </button>
        </div>
      </header>
      <Alert error={move.error} />

      {editing ? (
        <div className="mt-4 border-l-2 border-magenta pl-4">
          <DayForm day={day} context={context} onDone={() => setEditing(false)} />
        </div>
      ) : (
        day.notes && <p className="mt-3 whitespace-pre-line text-sm text-navy/80">{day.notes}</p>
      )}

      <div className="mt-5 flex flex-col gap-5">
        <Activities itineraryId={itineraryId} dayId={day.id} activities={day.activities} currencies={context.currencies} defaultCurrency={context.defaultCurrency} />
        <BudgetEntries entries={day.budgetEntries} itineraryId={itineraryId} dayId={day.id} cityId={day.cityId} currencies={context.currencies} defaultCurrency={context.defaultCurrency} />
        <TransportCosts
          costs={day.transportCosts}
          cities={cities}
          tripCountries={context.tripCountries}
          itineraryId={itineraryId}
          dayId={day.id}
          cityId={day.cityId}
          currencies={context.currencies}
          defaultCurrency={context.defaultCurrency}
        />
        <DayBookings itineraryId={itineraryId} dayId={day.id} bookings={day.bookings} />
      </div>

      <ConfirmDialog
        open={confirming}
        title={`Delete day ${day.dayNumber}?`}
        message={`${cityName} on ${longDate(day.date)}, with its activities and costs, will be removed. The days after it move up a day.`}
        confirmLabel="Delete day"
        busy={remove.busy}
        error={remove.error}
        onConfirm={async () => {
          const done = await remove.run(() => api(`/itineraries/${itineraryId}/days/${day.id}`, { method: "DELETE" }));
          if (done.ok) setConfirming(false);
        }}
        onCancel={() => {
          setConfirming(false);
          remove.setError(null);
        }}
      />
    </article>
  );
}

/** A day's city and notes (ITN-05), or a new day when there is no `day` */
export function DayForm({ day, context, onDone }: { day?: Day; context: DayContext; onDone?: () => void }) {
  const id = useId();
  const { itineraryId, dayCount, cities, tripCountries } = context;
  const { busy, error, setError, run } = useAction();
  const [cityId, setCityId] = useState(day?.cityId ?? "");
  const [notes, setNotes] = useState(day?.notes ?? "");
  const [position, setPosition] = useState(String(dayCount + 1));

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!cityId) return setError("Choose the city for this day.");
    if (day) {
      const done = await run(() => api(`/itineraries/${itineraryId}/days/${day.id}`, { method: "PATCH", body: { cityId, notes } }));
      if (done.ok) onDone?.();
      return;
    }
    const at = Number(position);
    const body = { cityId, ...(notes.trim() && { notes }), ...(at <= dayCount && { position: at }) };
    const done = await run(() => api(`/itineraries/${itineraryId}/days`, { method: "POST", body }));
    if (done.ok) {
      setNotes("");
      setPosition(String(dayCount + 2));
      onDone?.();
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <div className="flex flex-wrap gap-3">
        <Field id={`${id}-city`} label="City" className="min-w-48 flex-1">
          <CitySelect id={`${id}-city`} cities={cities} tripCountries={tripCountries} value={cityId} onChange={setCityId} />
        </Field>
        {!day && dayCount > 0 && (
          <Field id={`${id}-position`} label="Where" className="w-48">
            <select id={`${id}-position`} className={ui.input} value={position} onChange={(e) => setPosition(e.target.value)}>
              <option value={dayCount + 1}>After the last day</option>
              {Array.from({ length: dayCount }, (_, i) => (
                <option key={i} value={i + 1}>
                  Before day {i + 1}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Field id={`${id}-notes`} label="Notes (optional)">
        <textarea id={`${id}-notes`} className={ui.input} rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Museum day" />
      </Field>
      <Alert error={error} />
      <div className="flex items-center gap-4">
        <button type="submit" className={ui.button} disabled={busy}>
          {busy ? "Saving…" : day ? "Save day" : "Add day"}
        </button>
        {day && onDone && (
          <button type="button" className={ui.ghost} onClick={onDone} disabled={busy}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
