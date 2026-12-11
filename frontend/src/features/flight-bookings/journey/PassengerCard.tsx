"use client";

// FLT-19 and FLT-21 inside the 3D journey: the card that pops up over the
// seat deck once a seat is picked ("who's flying with us?"), with the seat on
// its stub, and the airline's policies to accept before the details are sent.
// The checks match PassengerForm.tsx; the backend checks everything again.
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { countryOptions } from "../download";
import { money, PASSENGER_LABEL, plural } from "../format";
import type { FlightBookingDetail, PassengerType } from "../types";
import { ui } from "../ui";
import { TierTable } from "../components/parts";

export interface Draft {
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

export function emptyDraft(type: PassengerType, saved?: FlightBookingDetail["passengers"][number]): Draft {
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
}

/** What is still missing from one passenger, in words */
export function draftProblems(d: Draft, booking: FlightBookingDetail): string[] {
  const international = booking.segments.some((s) => s.origin.countryCode !== s.destination.countryCode);
  const lastArrival = booking.segments[booking.segments.length - 1].arrivalLocal.date;
  const list: string[] = [];
  if (!NAME.test(d.firstName.trim()) || !NAME.test(d.lastName.trim())) list.push("first and last name, in letters");
  if (!d.dateOfBirth) list.push("date of birth");
  if (international && !d.passportNumber) list.push("passport number (the trip crosses a border)");
  if (d.passportNumber && !/^[A-Z0-9]{5,20}$/.test(d.passportNumber)) list.push("a passport number of 5 to 20 letters or digits");
  if (d.passportNumber && !d.passportExpiry) list.push("passport expiry date");
  if (d.passportExpiry && d.passportExpiry <= lastArrival) list.push("a passport valid after the trip ends");
  return list;
}

/** A modal over the 3D stage: keeps focus inside, closes on Escape */
function Modal({ label, onClose, children, wide = false }: { label: string; onClose?: () => void; children: ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const before = document.activeElement as HTMLElement | null;
    el.querySelector<HTMLElement>("input, select, button")?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onClose) onClose();
      if (e.key !== "Tab") return;
      const all = [...el.querySelectorAll<HTMLElement>("input, select, button, a, [tabindex='0']")].filter((x) => !x.hasAttribute("disabled"));
      if (!all.length) return;
      const [first, last] = [all[0], all[all.length - 1]];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    el.addEventListener("keydown", key);
    return () => {
      el.removeEventListener("keydown", key);
      before?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="journey-modal absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-navy/25 p-3 sm:p-6">
      <div ref={box} role="dialog" aria-modal="true" aria-label={label} className={`journey-pop w-full ${wide ? "max-w-3xl" : "max-w-2xl"}`}>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={ui.label}>{label}</span>
      {children}
    </label>
  );
}

/** One passenger's details, on a boarding-pass card with the seat on its stub */
export function PassengerCard({
  booking,
  index,
  draft,
  seats,
  count,
  onSave,
  onClose,
}: {
  booking: FlightBookingDetail;
  index: number;
  draft: Draft;
  /** The seat on each leg, if chosen */
  seats: (string | null)[];
  count: number;
  onSave: (draft: Draft) => void;
  onClose: () => void;
}) {
  const countries = useMemo(() => countryOptions(), []);
  const [d, setD] = useState(draft);
  const [touched, setTouched] = useState(false);
  const problems = draftProblems(d, booking);
  const maxBags = Math.min(...booking.policies.map((p) => p.baggage.maxExtraBags), 10);
  const bagPrice = booking.policies.reduce((sum, p) => sum + p.baggage.extraBagPrice, 0);
  const lastArrival = booking.segments[booking.segments.length - 1].arrivalLocal.date;
  const international = booking.segments.some((s) => s.origin.countryCode !== s.destination.countryCode);
  const name = `${d.firstName} ${d.lastName}`.trim();
  const first = booking.segments[0];
  const update = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (problems.length) return;
    onSave({ ...d, firstName: d.firstName.trim(), lastName: d.lastName.trim(), extraBags: d.type === "infant" ? 0 : d.extraBags });
  };

  return (
    <Modal label={`Passenger ${index + 1} details`} onClose={onClose}>
      <form onSubmit={submit} noValidate className="journey-card">
        <div className="journey-card-head">
          <div className="min-w-0">
            <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-cream-light/70">
              Passenger {index + 1} of {count} · {PASSENGER_LABEL[d.type]}
            </p>
            <p className="font-display text-2xl font-extrabold italic uppercase tracking-[-0.02em] text-cream-light sm:text-3xl">Who&apos;s flying with us?</p>
          </div>
          <button type="button" onClick={onClose} className="shrink-0 text-xs font-bold uppercase tracking-[0.14em] text-cream-light/80 underline-offset-4 hover:underline">
            Close
          </button>
        </div>

        <div className="relative grid md:grid-cols-[minmax(0,1fr)_12rem]">
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label="First name">
              <input className={ui.input} autoComplete={index === 0 ? "given-name" : "off"} maxLength={50} value={d.firstName} onChange={(e) => update({ firstName: e.target.value })} />
            </Field>
            <Field label="Last name">
              <input className={ui.input} autoComplete={index === 0 ? "family-name" : "off"} maxLength={50} value={d.lastName} onChange={(e) => update({ lastName: e.target.value })} />
            </Field>
            <Field label="Date of birth">
              <input type="date" className={ui.input} value={d.dateOfBirth} max={new Date().toISOString().slice(0, 10)} onChange={(e) => update({ dateOfBirth: e.target.value })} />
            </Field>
            <Field label="Nationality">
              <select className={ui.select} value={d.nationality} onChange={(e) => update({ nationality: e.target.value })}>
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
                onChange={(e) => update({ passportNumber: e.target.value.toUpperCase().replace(/\s/g, ""), ...(e.target.value ? {} : { passportExpiry: "" }) })}
              />
            </Field>
            <Field label="Passport expiry">
              <input type="date" className={ui.input} value={d.passportExpiry} min={lastArrival} disabled={!d.passportNumber} onChange={(e) => update({ passportExpiry: e.target.value })} />
            </Field>
            {d.type !== "infant" && maxBags > 0 && (
              <div className="sm:col-span-2">
                <p className={ui.label}>Extra bags</p>
                <div className="mt-1 flex flex-wrap items-center gap-3">
                  <div className="inline-flex items-center border-[1.5px] border-navy bg-cream-light">
                    <button type="button" className="grid size-9 place-items-center font-bold text-navy disabled:opacity-40" disabled={d.extraBags <= 0} onClick={() => update({ extraBags: d.extraBags - 1 })} aria-label="Fewer extra bags">
                      −
                    </button>
                    <output className="w-8 text-center font-display text-lg font-extrabold italic text-navy" aria-label="Extra bags">
                      {d.extraBags}
                    </output>
                    <button type="button" className="grid size-9 place-items-center font-bold text-navy disabled:opacity-40" disabled={d.extraBags >= maxBags} onClick={() => update({ extraBags: d.extraBags + 1 })} aria-label="More extra bags">
                      +
                    </button>
                  </div>
                  <span className="text-xs text-navy/70">
                    {money(bagPrice, booking.price.currency)} each for the whole trip, up to {plural(maxBags, "bag")}
                  </span>
                </div>
              </div>
            )}
            {touched && problems.length > 0 && (
              <p role="alert" className={`${ui.error} sm:col-span-2`}>
                Still needed: {problems.join(", ")}.
              </p>
            )}
          </div>

          <div className="journey-card-stub flex flex-col justify-between gap-4 p-5">
            <div>
              <p className={ui.label}>Seat</p>
              <p className="font-display text-4xl font-extrabold italic tracking-[-0.03em] text-navy">{d.type === "infant" ? "LAP" : seats[0] ?? "ANY"}</p>
              {booking.segments.length > 1 && d.type !== "infant" && <p className="text-xs text-navy/70">Return: {seats[1] ?? "pick next"}</p>}
            </div>
            <div className="text-sm text-navy">
              <p className="font-display text-lg font-extrabold italic">
                {first.origin.iata} → {first.destination.iata}
              </p>
              <p className="text-xs text-navy/70">
                {first.flightNumber} · {first.cabinClass}
              </p>
              <p className="mt-1 truncate font-semibold">{name || "First Last"}</p>
            </div>
            <button type="submit" className={`${ui.primary} w-full justify-center`}>
              <span>{index + 1 < count ? "Save, next" : "Save"}</span>
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** FLT-21 / PAY-02: the airline's baggage and refund rules, accepted before the details are sent */
export function PoliciesCard({
  booking,
  busy,
  error,
  onAccept,
  onClose,
}: {
  booking: FlightBookingDetail;
  busy: boolean;
  error: string | null;
  onAccept: () => void;
  onClose: () => void;
}) {
  const [accepted, setAccepted] = useState(booking.policiesAcceptedAt !== null);
  return (
    <Modal label="Airline policies" onClose={busy ? undefined : onClose} wide>
      <section className="panel max-h-[min(40rem,85svh)] space-y-5 overflow-y-auto bg-cream-light p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className={ui.label}>Before we print anything</p>
            <h2 className="font-display text-2xl font-extrabold italic tracking-[-0.02em] text-navy">The airline&apos;s rules</h2>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className={ui.ghost}>
            Back to seats
          </button>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          {booking.policies.map((policy) => (
            <div key={policy.flightNumber} className="space-y-3">
              <p className={ui.label}>Baggage · {policy.flightNumber}</p>
              <p className="text-sm text-navy">
                {plural(policy.baggage.includedBags, "bag")} up to {policy.baggage.maxKgPerBag} kg included. Extra bags{" "}
                {money(policy.baggage.extraBagPrice, booking.price.currency)} each, at most {policy.baggage.maxExtraBags}.
              </p>
              <p className={ui.label}>Cancellation refunds · {policy.flightNumber}</p>
              <TierTable tiers={policy.cancellationTiers} />
            </div>
          ))}
        </div>
        <label className="flex items-start gap-3 border-t-[1.5px] border-navy/15 pt-4 text-sm text-navy">
          <input type="checkbox" className={ui.check} checked={accepted} disabled={busy} onChange={(e) => setAccepted(e.target.checked)} />
          <span>I have read the baggage and cancellation policies above and accept them for everyone on this booking.</span>
        </label>
        {error && (
          <p role="alert" className={ui.error}>
            {error}
          </p>
        )}
        <button type="button" className={`${ui.primary} w-full justify-center`} disabled={!accepted || busy} onClick={onAccept}>
          <span>{busy ? "Saving passengers and seats…" : "Accept and go to check-out"}</span>
        </button>
      </section>
    </Modal>
  );
}
