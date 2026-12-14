"use client";

import { useEffect, useId, useState, type FormEvent } from "react";

import { api } from "../../client";
import { localDateTime, longDate, money } from "../../format";
import type { Airport, FlightPage, FlightResult, FlightSearch } from "../../types";
import { ui } from "../../ui";
import { useAction } from "../../useAction";
import { Alert, Field } from "./fields";

const CABINS = ["Economy", "Premium Economy", "Business", "First"];

/**
 * ITN-26: flights from an airport of the traveller's choice to any airport
 * in the city of day 1, out on the start date and back on the last day,
 * through the flight search (FLT-11, FLT-12).
 */
export function FlightFinder({
  itineraryId,
  firstCity,
  firstCityId,
  startDate,
  endDate,
}: {
  itineraryId: string;
  firstCity: string;
  firstCityId: string;
  startDate: string;
  endDate: string | null;
}) {
  const id = useId();
  const search = useAction();
  const [airports, setAirports] = useState<Airport[] | null>(null);
  const [chosen, setOrigin] = useState<string | null>(null);
  // Until one is chosen: the first airport outside the city the trip starts in
  const origin = chosen ?? (airports ?? []).find((a) => a.cityId !== firstCityId)?.iata ?? "";
  const [tripType, setTripType] = useState<"one-way" | "round-trip">(endDate && endDate !== startDate ? "round-trip" : "one-way");
  const [departureDate, setDepartureDate] = useState(startDate);
  const [returnDate, setReturnDate] = useState(endDate ?? startDate);
  const [adults, setAdults] = useState("1");
  const [children, setChildren] = useState("0");
  const [infants, setInfants] = useState("0");
  const [cabin, setCabin] = useState("");
  const [result, setResult] = useState<FlightSearch | null>(null);
  // The last search, to page through its flights (10 a page; GEN-05)
  const [sent, setSent] = useState<URLSearchParams | null>(null);
  const [pages, setPages] = useState({ page: 1, returnPage: 1 });

  useEffect(() => {
    api<Airport[]>("/airports")
      .then(setAirports)
      .catch(() => setAirports([]));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const query = new URLSearchParams({
      origin,
      tripType,
      departureDate,
      adults,
      children,
      infants,
      ...(tripType === "round-trip" && { returnDate }),
      ...(cabin && { cabin }),
    });
    await load(query, 1, 1);
  }

  async function load(query: URLSearchParams, page: number, returnPage: number) {
    const paged = new URLSearchParams(query);
    paged.set("page", String(page));
    if (query.get("tripType") === "round-trip") paged.set("returnPage", String(returnPage));
    const done = await search.run(() => api<FlightSearch>(`/itineraries/${itineraryId}/flights?${paged}`), { refresh: false });
    if (!done.ok) return;
    setResult(done.value);
    setSent(query);
    setPages({ page, returnPage });
  }

  const turn = (leg: "page" | "returnPage") => (to: number) => {
    if (!sent) return;
    const next = { ...pages, [leg]: to };
    void load(sent, next.page, next.returnPage);
  };

  return (
    <section className="panel p-5" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className={ui.subtitle}>
        Fly there
      </h2>
      <p className={`${ui.muted} mt-1`}>Flights to {firstCity}, where day 1 starts.</p>
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
        <Field id={`${id}-origin`} label="From">
          <select id={`${id}-origin`} className={ui.input} value={origin} onChange={(e) => setOrigin(e.target.value)}>
            {airports === null && <option value="">Loading airports…</option>}
            {(airports ?? []).filter((a) => a.cityId !== firstCityId).map((a) => (
              <option key={a.iata} value={a.iata}>
                {a.iata} · {a.name}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="flex gap-4 text-sm font-semibold text-navy">
          <legend className="sr-only">Trip</legend>
          {(["round-trip", "one-way"] as const).map((value) => (
            <label key={value} className="flex items-center gap-1.5">
              <input type="radio" name={`${id}-trip`} className="accent-magenta" checked={tripType === value} onChange={() => setTripType(value)} />
              {value === "round-trip" ? "Return" : "One way"}
            </label>
          ))}
        </fieldset>
        <div className="flex gap-2">
          <Field id={`${id}-out`} label="Out" className="min-w-0 flex-1">
            <input id={`${id}-out`} type="date" className={ui.input} value={departureDate} onChange={(e) => setDepartureDate(e.target.value)} />
          </Field>
          {tripType === "round-trip" && (
            <Field id={`${id}-back`} label="Back" className="min-w-0 flex-1">
              <input id={`${id}-back`} type="date" className={ui.input} value={returnDate} onChange={(e) => setReturnDate(e.target.value)} />
            </Field>
          )}
        </div>
        <div className="flex gap-2">
          <Field id={`${id}-adults`} label="Adults" className="min-w-0 flex-1">
            <input id={`${id}-adults`} type="number" min="1" className={ui.input} value={adults} onChange={(e) => setAdults(e.target.value)} />
          </Field>
          <Field id={`${id}-children`} label="Children" className="min-w-0 flex-1">
            <input id={`${id}-children`} type="number" min="0" className={ui.input} value={children} onChange={(e) => setChildren(e.target.value)} />
          </Field>
          <Field id={`${id}-infants`} label="Infants" className="min-w-0 flex-1">
            <input id={`${id}-infants`} type="number" min="0" className={ui.input} value={infants} onChange={(e) => setInfants(e.target.value)} />
          </Field>
        </div>
        <Field id={`${id}-cabin`} label="Cabin">
          <select id={`${id}-cabin`} className={ui.input} value={cabin} onChange={(e) => setCabin(e.target.value)}>
            <option value="">Any</option>
            {CABINS.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
        <button type="submit" className={ui.button} disabled={search.busy}>
          {search.busy ? "Searching…" : "Search flights"}
        </button>
      </form>
      <Alert error={search.error} />
      {result && <FlightResults result={result} busy={search.busy} onPage={turn("page")} onReturnPage={turn("returnPage")} />}
    </section>
  );
}

function FlightResults({ result, busy, onPage, onReturnPage }: { result: FlightSearch; busy: boolean; onPage: (page: number) => void; onReturnPage: (page: number) => void }) {
  const { searchContext, flights } = result;
  return (
    <div className="mt-5 flex flex-col gap-4">
      <p className="text-xs text-navy/60">
        {searchContext.originAirport.iata} → {searchContext.destinationAirports.map((a) => a.iata).join(" / ")}, {longDate(searchContext.departureDate)}
        {searchContext.returnDate && ` – ${longDate(searchContext.returnDate)}`}
      </p>
      {flights.results.map(({ arrivalAirport, search }) =>
        "outbound" in search ? (
          <div key={arrivalAirport} className="flex flex-col gap-3">
            <Leg title={`Out to ${arrivalAirport}`} page={search.outbound} busy={busy} onPage={onPage} />
            <Leg title={`Back from ${arrivalAirport}`} page={search.return} busy={busy} onPage={onReturnPage} />
            {search.message && <p className="text-sm text-navy/70">{search.message}.</p>}
          </div>
        ) : (
          <Leg key={arrivalAirport} title={`To ${arrivalAirport}`} page={search} busy={busy} onPage={onPage} />
        ),
      )}
    </div>
  );
}

function Leg({ title, page, busy, onPage }: { title: string; page: FlightPage; busy: boolean; onPage: (page: number) => void }) {
  const at = page.page ?? 1;
  const of = page.totalPages ?? 1;
  return (
    <div>
      <h3 className={ui.label}>{title}</h3>
      {page.items.length === 0 ? (
        <p className="mt-1 text-sm text-navy/60">{page.message ?? "No flights found"}.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {page.items.map((flight) => (
            <FlightRow key={flight.id} flight={flight} />
          ))}
        </ul>
      )}
      {/* ITN-26, GEN-05: each leg pages on its own */}
      {of > 1 && (
        <div className="mt-2 flex items-center justify-between gap-3 text-xs">
          <button type="button" className={ui.link} disabled={busy || at <= 1} onClick={() => onPage(at - 1)}>
            ← Previous
          </button>
          <span className="text-navy/60">
            Page {at} of {of}
          </span>
          <button type="button" className={ui.link} disabled={busy || at >= of} onClick={() => onPage(at + 1)}>
            Next →
          </button>
        </div>
      )}
    </div>
  );
}

function FlightRow({ flight }: { flight: FlightResult }) {
  const cheapest = flight.cabins.reduce<FlightResult["cabins"][number] | null>((best, c) => (!best || c.price < best.price ? c : best), null);
  return (
    <li className="border-[1.5px] border-navy/25 bg-cream-light p-2.5 text-sm">
      <div className="flex justify-between gap-2">
        <span className="font-display font-bold text-navy">
          {flightCode(flight)} <span className="font-sans text-xs font-normal text-navy/60">{flight.airline.name}</span>
        </span>
        {cheapest && (
          <span className="font-semibold text-navy">
            {money(cheapest.totalFare ?? cheapest.price, flight.currency)}
            <span className="text-xs font-normal text-navy/60"> {cheapest.cabinClass}</span>
          </span>
        )}
      </div>
      <p className="text-xs text-navy/70">
        {flight.departureAirport} {localDateTime(flight.departureTimeLocal)} → {flight.arrivalAirport} {localDateTime(flight.arrivalTimeLocal)}
      </p>
    </li>
  );
}

/** "MS777" stays as is; a bare "777" becomes "MS 777" */
function flightCode(flight: FlightResult): string {
  return flight.flightNumber.startsWith(flight.airline.code) ? flight.flightNumber : `${flight.airline.code} ${flight.flightNumber}`;
}
