"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { countryOptions } from "../download";
import { money, PASSENGER_LABEL, passengerTypes, plural } from "../format";
import type { FlightBookingDetail, PassengerType } from "../types";
import { ui } from "../ui";
import "./motion.css";
import { TierTable } from "./parts";

interface Draft {
  type: PassengerType;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  nationality: string;
  passportNumber: string;
  passportExpiry: string;
  extraBags: number;
}

const NAME = /^[\p{L}][\p{L}\p{M} .'-]*$/u;

/**
 * FLT-19: each passenger's name, date of birth and passport, with optional
 * extra bags up to the airline's limit. FLT-21 / PAY-02: the airline's
 * baggage and cancellation policies are shown and accepted here. Sends
 * POST /api/flight-bookings; it can be sent again while the hold lasts.
 */
export function PassengerForm({ booking }: { booking: FlightBookingDetail }) {
  const router = useRouter();
  const countries = useMemo(() => countryOptions(), []);
  const types = passengerTypes(booking.passengerCounts);
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    types.map((type, i) => {
      const saved = booking.passengers[i];
      return {
        type,
        firstName: saved?.firstName ?? "",
        lastName: saved?.lastName ?? "",
        dateOfBirth: saved?.dateOfBirth ?? "",
        nationality: saved?.nationality ?? "EG",
        passportNumber: saved?.passportNumber ?? "",
        passportExpiry: saved?.passportExpiry ?? "",
        extraBags: saved?.extraBags ?? 0,
      };
    }),
  );
  const [accepted, setAccepted] = useState(booking.policiesAcceptedAt !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const international = booking.segments.some((s) => s.origin.countryCode !== s.destination.countryCode);
  const maxBags = Math.min(...booking.policies.map((p) => p.baggage.maxExtraBags), 10);
  const bagPrice = booking.policies.reduce((sum, p) => sum + p.baggage.extraBagPrice, 0);
  const bags = drafts.reduce((sum, d) => sum + d.extraBags, 0);
  const lastArrival = booking.segments[booking.segments.length - 1].arrivalLocal.date;

  const problems = drafts.map((d) => {
    const list: string[] = [];
    if (!NAME.test(d.firstName.trim()) || !NAME.test(d.lastName.trim())) list.push("first and last name, in letters");
    if (!d.dateOfBirth) list.push("date of birth");
    if (international && !d.passportNumber) list.push("passport number (the trip crosses a border)");
    if (d.passportNumber && !/^[A-Z0-9]{5,20}$/.test(d.passportNumber)) list.push("a passport number of 5 to 20 letters or digits");
    if (d.passportNumber && !d.passportExpiry) list.push("passport expiry date");
    if (d.passportExpiry && d.passportExpiry <= lastArrival) list.push("a passport valid after the trip ends");
    return list;
  });
  const ready = accepted && problems.every((p) => p.length === 0);

  function update(index: number, patch: Partial<Draft>) {
    setDrafts((list) => list.map((d, i) => (i === index ? { ...d, ...patch } : d)));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api<FlightBookingDetail>("/flight-bookings", {
        method: "POST",
        body: {
          bookingId: booking.id,
          acceptPolicies: true,
          passengers: drafts.map((d) => ({
            type: d.type,
            firstName: d.firstName.trim(),
            lastName: d.lastName.trim(),
            dateOfBirth: d.dateOfBirth,
            nationality: d.nationality,
            ...(d.passportNumber ? { passportNumber: d.passportNumber, passportExpiry: d.passportExpiry } : {}),
            extraBags: d.type === "infant" ? 0 : d.extraBags,
          })),
        },
      });
      router.push(`/flight-bookings/${booking.id}/review`);
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
  }

  const route = booking.segments.length > 1 ? `${booking.segments[0].origin.iata} ⇄ ${booking.segments[0].destination.iata}` : `${booking.segments[0].origin.iata} → ${booking.segments[0].destination.iata}`;
  const done = problems.filter((p) => p.length === 0).length;

  return (
    <form onSubmit={submit} noValidate className="space-y-8">
      {/* Who is done: one chip per passenger, ticked as each pass is complete */}
      <ol className="flex flex-wrap gap-2" aria-label="Passengers">
        {drafts.map((d, i) => {
          const ok = problems[i].length === 0;
          const name = `${d.firstName} ${d.lastName}`.trim();
          return (
            <li key={i}>
              <a
                href={`#passenger-${i + 1}`}
                className={`inline-flex items-center gap-2 border-[1.5px] px-3 py-1.5 text-xs font-bold uppercase tracking-[0.1em] transition ${
                  ok ? "border-navy bg-navy text-cream-light" : "border-navy/40 bg-cream-light text-navy hover:border-navy"
                }`}
              >
                <span className={`grid size-5 place-items-center rounded-full border-[1.5px] ${ok ? "border-cream-light" : "border-navy/40"}`}>{ok ? "✓" : i + 1}</span>
                {name || PASSENGER_LABEL[d.type].split(" ")[0]}
              </a>
            </li>
          );
        })}
        <li className="self-center pl-1 text-xs text-navy/60">
          {done} of {drafts.length} ready
        </li>
      </ol>

      {drafts.map((d, i) => {
        const ok = problems[i].length === 0;
        const name = `${d.firstName} ${d.lastName}`.trim();
        return (
          <fieldset
            key={i}
            id={`passenger-${i + 1}`}
            className="pass-card rise-in scroll-mt-28"
            style={{ ["--delay" as string]: `${0.08 * i}s` }}
            disabled={busy}
          >
            <legend className="sr-only">Passenger {i + 1}</legend>
            <div className="pass-card-head">
              <div className="min-w-0">
                <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-cream-light/70">
                  Passenger {i + 1} · {PASSENGER_LABEL[d.type]}
                </p>
                <p className={`truncate font-display text-2xl font-extrabold italic uppercase tracking-[-0.02em] sm:text-3xl ${name ? "text-cream-light" : "text-cream-light/35"}`}>
                  {name || "First Last"}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-cream-light/70">contrail</p>
                <p className="font-display text-lg font-extrabold italic text-cream-light">{route}</p>
              </div>
            </div>

            <div className="relative grid md:grid-cols-[minmax(0,1fr)_13rem]">
              <div className="grid gap-4 p-5 sm:grid-cols-2">
                <Field label="First name">
                  <input className={ui.input} autoComplete={i === 0 ? "given-name" : "off"} maxLength={50} value={d.firstName} onChange={(e) => update(i, { firstName: e.target.value })} />
                </Field>
                <Field label="Last name">
                  <input className={ui.input} autoComplete={i === 0 ? "family-name" : "off"} maxLength={50} value={d.lastName} onChange={(e) => update(i, { lastName: e.target.value })} />
                </Field>
                <Field label="Date of birth">
                  <input type="date" className={ui.input} value={d.dateOfBirth} max={new Date().toISOString().slice(0, 10)} onChange={(e) => update(i, { dateOfBirth: e.target.value })} />
                </Field>
                <Field label="Nationality">
                  <select className={ui.select} value={d.nationality} onChange={(e) => update(i, { nationality: e.target.value })}>
                    {countries.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label={international ? "Passport number" : "Passport number (optional)"}>
                  <input
                    className={`${ui.input} uppercase tracking-[0.12em]`}
                    maxLength={20}
                    value={d.passportNumber}
                    onChange={(e) => update(i, { passportNumber: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })}
                  />
                </Field>
                <Field label="Passport expiry">
                  <input type="date" className={ui.input} value={d.passportExpiry} min={lastArrival} disabled={!d.passportNumber} onChange={(e) => update(i, { passportExpiry: e.target.value })} />
                </Field>
                {touched && problems[i].length > 0 && <p className="text-sm font-semibold text-magenta-deep sm:col-span-2">Still needed: {problems[i].join(", ")}.</p>}
              </div>

              <div className="pass-card-stub">
                {ok && (
                  <span className="stamp absolute right-3 top-3 text-navy" aria-hidden>
                    Ready
                  </span>
                )}
                <p className={ui.label}>Extra bags</p>
                {d.type === "infant" ? (
                  <p className="mt-2 text-xs text-navy/70">Infants ride on a lap and have no bag allowance of their own.</p>
                ) : maxBags === 0 ? (
                  <p className="mt-2 text-xs text-navy/70">This airline sells no extra bags.</p>
                ) : (
                  <>
                    <div className="mt-3 flex min-h-12 items-end gap-1" aria-hidden>
                      {Array.from({ length: d.extraBags }, (_, n) => (
                        <Suitcase key={n} />
                      ))}
                      {d.extraBags === 0 && <span className="pb-1 text-xs text-navy/50">Cabin bag only</span>}
                    </div>
                    <div className="mt-3 inline-flex items-center border-[1.5px] border-navy bg-cream-light">
                      <button
                        type="button"
                        className="grid size-9 place-items-center font-bold text-navy hover:bg-cream active:scale-90 disabled:opacity-40"
                        aria-label={`Fewer extra bags for passenger ${i + 1}`}
                        disabled={d.extraBags === 0}
                        onClick={() => update(i, { extraBags: d.extraBags - 1 })}
                      >
                        −
                      </button>
                      <output className="w-8 text-center font-display text-lg font-extrabold italic text-navy" aria-label={`Extra bags for passenger ${i + 1}`}>
                        {d.extraBags}
                      </output>
                      <button
                        type="button"
                        className="grid size-9 place-items-center font-bold text-navy hover:bg-cream active:scale-90 disabled:opacity-40"
                        aria-label={`More extra bags for passenger ${i + 1}`}
                        disabled={d.extraBags >= maxBags}
                        onClick={() => update(i, { extraBags: d.extraBags + 1 })}
                      >
                        +
                      </button>
                    </div>
                    <p className="mt-2 text-xs text-navy/60">
                      Up to {maxBags}, {money(bagPrice, booking.price.currency)} each for the whole trip
                    </p>
                  </>
                )}
              </div>
            </div>
          </fieldset>
        );
      })}

      <section className="panel space-y-5 p-5" aria-labelledby="policies-title">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="policies-title" className={ui.subtitle}>
            The fine print
          </h2>
          <p className={ui.label}>Airline policies</p>
        </div>
        {booking.policies.map((policy) => (
          <div key={policy.flightNumber} className="grid gap-5 border-t border-navy/15 pt-4 first:border-t-0 first:pt-0 md:grid-cols-2">
            <div>
              <p className={ui.label}>Baggage · {policy.flightNumber}</p>
              <ul className="mt-2 space-y-1 text-sm text-navy">
                <li>{plural(policy.baggage.includedBags, "bag")} included per passenger, up to {policy.baggage.maxKgPerBag} kg each</li>
                <li>
                  Extra bags: {policy.baggage.maxExtraBags > 0 ? `up to ${policy.baggage.maxExtraBags}, ${money(policy.baggage.extraBagPrice, booking.price.currency)} each` : "not sold"}
                </li>
                <li>Infants travel without their own bag allowance</li>
              </ul>
            </div>
            <div>
              <p className={ui.label}>Cancellation refunds · {policy.flightNumber}</p>
              <div className="mt-2">
                <TierTable tiers={policy.cancellationTiers} />
              </div>
            </div>
          </div>
        ))}
        <label
          className={`flex cursor-pointer items-start gap-3 border-[1.5px] p-4 text-sm font-semibold text-navy transition ${
            accepted ? "border-navy bg-cream shadow-[0.22rem_0.22rem_0_var(--color-magenta)]" : "border-dashed border-navy/40"
          }`}
        >
          <input type="checkbox" className={ui.check} checked={accepted} disabled={busy} onChange={(e) => setAccepted(e.target.checked)} />
          <span>
            I have read and accept the baggage and cancellation policies above.
            {accepted && <span className="mt-1 block font-display text-lg italic text-navy/80">Signed, {`${drafts[0].firstName} ${drafts[0].lastName}`.trim() || "the lead passenger"}</span>}
          </span>
        </label>
      </section>

      <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-4 border-[1.5px] border-navy bg-cream-light px-4 py-3 shadow-[0.35rem_0.35rem_0_var(--color-navy)]">
        <div className="text-sm text-navy">
          <p className="font-semibold">
            {done} of {drafts.length} passengers ready
          </p>
          <p className="text-xs text-navy/70">{bags > 0 ? `${plural(bags, "extra bag")}: ${money(bags * bagPrice, booking.price.currency)} added to the fare` : "No extra bags"}</p>
        </div>
        <button type="submit" className={ui.primary} disabled={busy || (touched && !ready)}>
          <span>{busy ? "Saving…" : "Review the booking"}</span>
        </button>
      </div>
      {touched && !accepted && <p className="text-right text-sm font-semibold text-magenta-deep">Accept the airline policies to continue.</p>}
      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}
    </form>
  );
}

/** A little suitcase per extra bag; pops in as it is added */
function Suitcase() {
  return (
    <svg viewBox="0 0 32 40" className="pop-in h-11 w-9">
      <path d="M11 8V4h10v4" fill="none" stroke="var(--color-navy)" strokeWidth="2.5" />
      <rect x="3" y="8" width="26" height="28" rx="3" className="fill-cream" stroke="var(--color-navy)" strokeWidth="2.5" />
      <path d="M10 8v28M22 8v28" stroke="var(--color-navy)" strokeWidth="2" />
      <path d="M3 20h26" stroke="var(--color-magenta)" strokeWidth="3" />
      <circle cx="8" cy="38" r="1.8" fill="var(--color-navy)" />
      <circle cx="24" cy="38" r="1.8" fill="var(--color-navy)" />
    </svg>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className={ui.label}>{label}</span>
      {children}
    </label>
  );
}
