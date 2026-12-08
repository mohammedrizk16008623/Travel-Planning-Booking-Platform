"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";

import { api } from "../client";
import type { Country, ItineraryDetail } from "../types";
import { ui } from "../ui";
import { useAction } from "../useAction";

type Values = { title: string; countries: string[]; startDate: string };

/**
 * ITN-01: an itinerary's title (required, at most 100 characters), one or
 * more countries from the seeded list, and a start date. Creates one, or
 * edits an existing one when `itinerary` is given.
 */
export function ItineraryForm({
  countries,
  itinerary,
  onDone,
}: {
  countries: Country[];
  itinerary?: Pick<ItineraryDetail, "id" | "title" | "countries" | "startDate">;
  onDone?: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const { busy, error, setError, run } = useAction();
  const [values, setValues] = useState<Values>({
    title: itinerary?.title ?? "",
    countries: itinerary?.countries ?? [],
    startDate: itinerary?.startDate ?? "",
  });

  function toggle(code: string) {
    setValues((v) => ({
      ...v,
      countries: v.countries.includes(code) ? v.countries.filter((c) => c !== code) : [...v.countries, code],
    }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!values.title.trim()) return setError("Give the trip a title.");
    if (values.countries.length === 0) return setError("Pick at least one country.");
    if (!values.startDate) return setError("Pick a start date.");
    if (itinerary) {
      const done = await run(() => api(`/itineraries/${itinerary.id}`, { method: "PATCH", body: values }));
      if (done.ok) onDone?.();
    } else {
      const done = await run(() => api<ItineraryDetail>("/itineraries", { method: "POST", body: values }), { refresh: false });
      if (done.ok) router.push(`/itineraries/${done.value.id}`);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5" noValidate>
      <div>
        <label htmlFor={`${id}-title`} className={ui.label}>
          Title
        </label>
        <input
          id={`${id}-title`}
          className={ui.input}
          value={values.title}
          maxLength={100}
          required
          placeholder="Two weeks in Egypt and France"
          onChange={(e) => setValues((v) => ({ ...v, title: e.target.value }))}
        />
      </div>

      <fieldset>
        <legend className={ui.label}>Countries</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {countries.map((country) => {
            const on = values.countries.includes(country.code);
            return (
              <label
                key={country.code}
                className={`inline-flex cursor-pointer items-center gap-1.5 border-[1.5px] px-2.5 py-1 font-display text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-magenta ${
                  on ? "border-navy bg-magenta text-cream-light" : "border-navy/40 bg-cream-light text-navy hover:border-navy"
                }`}
              >
                <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(country.code)} />
                <span className="italic">{country.code}</span> {country.name}
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="max-w-xs">
        <label htmlFor={`${id}-start`} className={ui.label}>
          Start date
        </label>
        <input
          id={`${id}-start`}
          type="date"
          className={ui.input}
          value={values.startDate}
          required
          onChange={(e) => setValues((v) => ({ ...v, startDate: e.target.value }))}
        />
        <p className={`${ui.muted} mt-1`}>Each day&apos;s date follows from this.</p>
      </div>

      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-5">
        <button type="submit" className={itinerary ? ui.button : ui.primary} disabled={busy}>
          {itinerary ? (busy ? "Saving…" : "Save") : <span>{busy ? "Creating…" : "Create trip"}</span>}
        </button>
        {onDone && (
          <button type="button" className={ui.ghost} onClick={onDone} disabled={busy}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
