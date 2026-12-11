import { localClock, localDay, money, PASSENGER_LABEL, plural } from "../format";
import type { FlightBookingDetail } from "../types";
import { ui } from "../ui";

/**
 * FLT-21: everything the traveller pays for, checked at the kiosk before the
 * card: every leg with its seats, every passenger with their extra bags and
 * weight, each airline's bag allowance, and the total (the backend's figures).
 */
export function TripCheck({ booking }: { booking: FlightBookingDetail }) {
  const { price } = booking;
  const name = (i: number) => {
    const p = booking.passengers[i];
    return p ? `${p.firstName} ${p.lastName}`.trim() : `Passenger ${i + 1}`;
  };
  return (
    <div className="space-y-4 text-sm text-navy">
      <section aria-label="Flights">
        <p className={ui.kicker}>{booking.segments.length === 2 ? "Both flights" : "Flight"}</p>
        <ul className="space-y-2">
          {booking.segments.map((s, i) => {
            const rules = booking.policies.find((p) => p.flightNumber === s.flightNumber)?.baggage;
            return (
              <li key={`${s.flightId}-${i}`} className="border-l-[3px] border-navy pl-3">
                <p className="font-display text-base font-extrabold italic">
                  {s.origin.iata} → {s.destination.iata} <span className="text-xs font-semibold not-italic text-navy/70">{s.flightNumber} · {s.cabinClass}</span>
                </p>
                <p className="text-xs text-navy/70">
                  {localDay(s.departureLocal.date)}, {localClock(s.departureLocal)} → {localClock(s.arrivalLocal)}
                </p>
                {s.seats.length > 0 && <p className="text-xs">Seats: {s.seats.map((x) => `${name(x.passengerIndex)} ${x.seat}`).join(" · ")}</p>}
                {rules && (
                  <p className="text-xs text-navy/70">
                    Included: {plural(rules.includedBags, "bag")} of up to {rules.maxKgPerBag} kg each
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-label="Passengers">
        <p className={ui.kicker}>{plural(booking.passengers.length, "passenger")}</p>
        <ul className="space-y-1">
          {booking.passengers.map((p, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-x-3">
              <span className="font-semibold">{name(i)}</span>
              <span className="text-xs text-navy/70">
                {PASSENGER_LABEL[p.type]}
                {p.type === "infant" ? ", on a lap" : p.extraBags ? `, +${plural(p.extraBags, "extra bag")}${p.extraBagsWeightKg ? ` (${p.extraBagsWeightKg} kg)` : ""}` : ", no extra bags"}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Price" className="border-t-[1.5px] border-navy/20 pt-3">
        <p className="flex justify-between gap-3 text-xs">
          <span>Fares</span>
          <span className="tabular-nums">{money(price.segments.reduce((sum, s) => sum + s.fareTotal, 0), price.currency)}</span>
        </p>
        <p className="flex justify-between gap-3 text-xs">
          <span>Extra baggage</span>
          <span className="tabular-nums">{money(price.baggageTotal, price.currency)}</span>
        </p>
        <p className="mt-1 flex items-baseline justify-between gap-3">
          <span className="text-[0.7rem] font-bold uppercase tracking-[0.16em]">Total</span>
          <span className={ui.stat}>{money(price.totalPrice, price.currency)}</span>
        </p>
      </section>
    </div>
  );
}
