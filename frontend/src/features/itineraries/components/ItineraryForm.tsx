
"use client";

import { useRouter } from "next/navigation";
import {
  useId,
  useState,
  type FormEvent,
} from "react";

import { refreshPostsWithTrips } from "../actions";
import { api } from "../client";
import type {
  Country,
  ItineraryDetail,
} from "../types";
import { ui } from "../ui";
import { useAction } from "../useAction";

import {
  validateItinerary,
  type ItineraryErrors,
  type ItineraryField,
  type ItineraryValues,
} from "../validation";

export function ItineraryForm({
  countries,
  itinerary,
  onDone,
}: {
  countries: Country[];
  itinerary?: Pick<
    ItineraryDetail,
    "id" | "title" | "countries" | "startDate"
  >;
  onDone?: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const { busy, error, setError, run } = useAction();

  const [values, setValues] = useState<ItineraryValues>({
    title: itinerary?.title ?? "",
    countries: itinerary?.countries ?? [],
    startDate: itinerary?.startDate ?? "",
  });

  const [errors, setErrors] = useState<ItineraryErrors>({});

  function clearFieldError(field: ItineraryField) {
    setErrors((current) => ({
      ...current,
      [field]: undefined,
    }));
  }

  function updateField(
    field: "title" | "startDate",
    value: string,
  ) {
    setValues((current) => ({
      ...current,
      [field]: value,
    }));
    clearFieldError(field);
  }

  function toggle(code: string) {
    setValues((current) => ({
      ...current,
      countries: current.countries.includes(code)
        ? current.countries.filter((c) => c !== code)
        : [...current.countries, code],
    }));

    clearFieldError("countries");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const checks = validateItinerary(values);
    setErrors(checks);
    setError(null);

    const first = (
      ["title", "countries", "startDate"] as const
    ).find((field) => checks[field]);

    if (first) {
      document
        .getElementById(
          `${id}-${first === "startDate" ? "start" : first}`,
        )
        ?.focus();
      return;
    }

    const payload: ItineraryValues = {
      title: values.title.trim(),
      countries: values.countries,
      startDate: values.startDate,
    };

    if (itinerary) {
      const done = await run(async () => {
        await api(`/itineraries/${itinerary.id}`, {
          method: "PATCH",
          body: payload,
        });
        await refreshPostsWithTrips().catch(() => {});
      });

      if (done.ok) onDone?.();
    } else {
      const done = await run(
        () =>
          api<ItineraryDetail>("/itineraries", {
            method: "POST",
            body: payload,
          }),
        { refresh: false },
      );

      if (done.ok) {
        router.push(`/itineraries/${done.value.id}`);
      }
    }
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-5"
      noValidate
    >
      <div>
        <label
          htmlFor={`${id}-title`}
          className={ui.label}
        >
          Title
        </label>

        <input
          id={`${id}-title`}
          className={ui.input}
          value={values.title}
          maxLength={100}
          required
          placeholder="Two weeks in Egypt and France"
          aria-invalid={Boolean(errors.title)}
          aria-describedby={
            errors.title ? `${id}-title-error` : undefined
          }
          onChange={(event) =>
            updateField("title", event.target.value)
          }
        />

        {errors.title && (
          <p
            id={`${id}-title-error`}
            className={ui.error}
          >
            {errors.title}
          </p>
        )}
      </div>

      <fieldset
        id={`${id}-countries`}
        tabIndex={-1}
        aria-describedby={
          errors.countries
            ? `${id}-countries-error`
            : undefined
        }
      >
        <legend className={ui.label}>
          Countries
        </legend>

        <div className="mt-2 flex flex-wrap gap-2">
          {countries.map((country) => {
            const selected = values.countries.includes(
              country.code,
            );

            return (
              <label
                key={country.code}
                className={[
                  "inline-flex cursor-pointer",
                  "items-center gap-1.5",
                  "border-[1.5px] px-2.5 py-1",
                  "font-display text-sm font-semibold",
                  "has-focus-visible:outline-2",
                  "has-focus-visible:outline-magenta",
                  selected
                    ? "border-navy bg-magenta text-cream-light"
                    : "border-navy/40 bg-cream-light text-navy hover:border-navy",
                ].join(" ")}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={selected}
                  onChange={() => toggle(country.code)}
                />

                <span className="italic">
                  {country.code}
                </span>

                {country.name}
              </label>
            );
          })}
        </div>

        {errors.countries && (
          <p
            id={`${id}-countries-error`}
            className={`${ui.error} mt-3`}
          >
            {errors.countries}
          </p>
        )}
      </fieldset>

      <div className="max-w-xs">
        <label
          htmlFor={`${id}-start`}
          className={ui.label}
        >
          Start date
        </label>

        <input
          id={`${id}-start`}
          type="date"
          className={ui.input}
          value={values.startDate}
          required
          aria-invalid={Boolean(errors.startDate)}
          aria-describedby={
            errors.startDate
              ? `${id}-start-error ${id}-start-hint`
              : `${id}-start-hint`
          }
          onChange={(event) =>
            updateField("startDate", event.target.value)
          }
        />

        <p
          id={`${id}-start-hint`}
          className={`${ui.muted} mt-1`}
        >
          Each day&apos;s date follows from this.
        </p>

        {errors.startDate && (
          <p
            id={`${id}-start-error`}
            className={ui.error}
          >
            {errors.startDate}
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-5">
        <button
          type="submit"
          className={itinerary ? ui.button : ui.primary}
          disabled={busy}
        >
          {itinerary
            ? busy
              ? "Saving…"
              : "Save"
            : (
              <span>
                {busy ? "Creating…" : "Create trip"}
              </span>
            )}
        </button>

        {onDone && (
          <button
            type="button"
            className={ui.ghost}
            onClick={onDone}
            disabled={busy}
          >
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
