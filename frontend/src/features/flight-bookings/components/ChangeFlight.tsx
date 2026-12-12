"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import { money } from "../format";
import type { BaggageRules, CabinClass, CancellationTier, ChangeLeg, FlightChangeResult } from "../types";
import { ChangePolicies } from "./ChangePolicies";
import { ui } from "../ui";

/**
 * FLT-27 (optional): move one flight of a Confirmed booking to another
 * flight on the same route (PATCH .../change-flight). The price difference
 * shown is an estimate from the search fares; the backend prices the change
 * itself and refunds a cheaper one to the card. A dearer one holds the new
 * seats for 10 minutes and goes on to pay the difference (change/pay).
 */
export function ChangeFlightOption({
  bookingId,
  leg,
  newFlightId,
  cabinClass,
  flightNumber,
  when,
  difference,
  currency,
  airline,
  baggage,
  tiers,
  blocked,
}: {
  bookingId: string;
  leg: ChangeLeg;
  newFlightId: string;
  cabinClass: CabinClass;
  flightNumber: string;
  when: string;
  /** New price minus the price paid for this flight (estimate) */
  difference: number;
  currency: string;
  airline: string;
  baggage: BaggageRules;
  tiers: CancellationTier[];
  /** Why this option cannot be picked, if it cannot */
  blocked?: string;
}) {
  const router = useRouter();
  const titleId = useId();
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const dearer = difference > 0;
  const priceLine =
    difference < 0
      ? `${money(-difference, currency)} back`
      : difference === 0
        ? "Same price"
        : `${money(difference, currency)} more`;

  async function change() {
    if (!accepted) {
      setCheckError("Tick the box to accept the airline's rules for the new flight.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const made = await api<FlightChangeResult>(`/flight-bookings/${encodeURIComponent(bookingId)}/change-flight`, {
        method: "PATCH",
        body: { leg, newFlightId, cabinClass, acceptPolicies: true },
      });
      setOpen(false);
      // The backend's price decides: pay the difference, or see the change and its refund
      const booking = `/flight-bookings/${encodeURIComponent(bookingId)}`;
      router.push(made.result === "awaiting_payment" ? `${booking}/change/pay` : `${booking}#changes`);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1">
      <span className={`text-sm font-semibold tabular-nums ${difference < 0 ? "text-navy" : "text-navy/75"}`}>{priceLine}</span>
      <button
        type="button"
        className={ui.secondary}
        disabled={Boolean(blocked)}
        title={blocked}
        onClick={() => {
          setAccepted(false);
          setError(null);
          setCheckError(null);
          setOpen(true);
        }}
      >
        Move here
      </button>
      {blocked && <span className="basis-full text-right text-xs text-navy/60">{blocked}</span>}

      <dialog
        ref={ref}
        onCancel={(event) => {
          event.preventDefault();
          if (!busy) setOpen(false);
        }}
        className="panel m-auto max-h-[90dvh] w-[min(30rem,calc(100%-2rem))] overflow-y-auto p-0 text-navy backdrop:bg-navy/45"
        aria-labelledby={titleId}
      >
        <div className="flex flex-col gap-4 p-6">
          <h2 id={titleId} className={ui.subtitle}>
            Move to {flightNumber}?
          </h2>
          <p className="text-sm">
            {cabinClass}, {when}. Your passengers, extra bags, booking reference and ticket numbers stay the same; any seats you picked on the old flight are dropped.
          </p>
          <p className="text-sm font-semibold tabular-nums">
            {difference < 0
              ? `About ${money(-difference, currency)} goes back to the card you paid with.`
              : dearer
                ? `About ${money(difference, currency)} to pay by card next. The new seats are held for 10 minutes, and you keep your flight until it is paid.`
                : "No money changes hands."}{" "}
            <span className="font-normal text-navy/70">The airline&apos;s system works out the exact amount.</span>
          </p>
          {open && <ChangePolicies baggage={baggage} tiers={tiers} currency={currency} />}
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className={ui.check}
              checked={accepted}
              onChange={(event) => {
                setAccepted(event.target.checked);
                setCheckError(null);
              }}
              aria-invalid={checkError ? true : undefined}
              aria-describedby={checkError ? `${titleId}-check` : undefined}
            />
            <span>I accept {airline}&apos;s baggage and cancellation rules for the new flight.</span>
          </label>
          {checkError && (
            <p id={`${titleId}-check`} className="text-xs font-semibold text-magenta-deep">
              {checkError}
            </p>
          )}
          {error && (
            <p role="alert" className={ui.error}>
              {error}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" className={ui.secondary} onClick={() => setOpen(false)} disabled={busy}>
              Keep my flight
            </button>
            <button type="button" className={ui.primary} onClick={change} disabled={busy}>
              <span>{busy ? (dearer ? "Holding seats…" : "Changing…") : dearer ? "Hold and pay" : "Change flight"}</span>
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
