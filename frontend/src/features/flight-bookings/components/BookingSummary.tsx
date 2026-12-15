import type { ReactNode } from "react";

import { localDay, money, PASSENGER_LABEL, plural } from "../format";
import type { FlightBookingDetail } from "../types";
import { ui } from "../ui";
import "./motion.css";
import { SegmentCard } from "./parts";

/** FLT-21, FLT-25: the legs of a booking, with each passenger's seat once chosen. */
export function Legs({ booking }: { booking: FlightBookingDetail }) {
  return (
    <section className="space-y-4" aria-label="Flights">
      {booking.segments.map((segment, index) => (
        <SegmentCard
          key={`${segment.flightId}-${index}`}
          segment={segment}
          label={booking.segments.length === 2 ? (index === 0 ? "Outbound" : "Return") : "Flight"}
          extra={
            segment.seats.length > 0 && (
              <p className="mt-4 border-t border-navy/15 pt-3 text-sm text-navy">
                Seats:{" "}
                {segment.seats.map((s) => `${booking.passengers[s.passengerIndex]?.firstName ?? `Passenger ${s.passengerIndex + 1}`} ${s.seat}`).join(" · ")}
              </p>
            )
          }
        />
      ))}
    </section>
  );
}

/** FLT-19, FLT-25: who travels, their documents and extra bags, as a manifest of small passes. */
export function Passengers({ booking }: { booking: FlightBookingDetail }) {
  if (booking.passengers.length === 0) return null;
  return (
    <section aria-labelledby="passengers-title">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="passengers-title" className={ui.subtitle}>
          Passengers
        </h2>
        <p className={ui.label}>{plural(booking.passengers.length, "traveller")}</p>
      </div>
      <ul className="mt-3 grid gap-3 sm:grid-cols-2">
        {booking.passengers.map((p, i) => (
          <li key={i} className="rise-in flex border-[1.5px] border-navy bg-cream-light shadow-[0.25rem_0.25rem_0_var(--color-navy)]" style={{ ["--delay" as string]: `${0.06 * i}s` }}>
            <div className="min-w-0 flex-1 p-4">
              <p className="text-[0.65rem] font-bold uppercase tracking-[0.14em] text-navy/60">
                {PASSENGER_LABEL[p.type]} · {p.nationality}
              </p>
              <p className="truncate font-display text-lg font-extrabold italic uppercase tracking-[-0.02em] text-navy">
                {p.firstName} {p.lastName}
              </p>
              <p className="mt-1 text-xs text-navy/70">Born {localDay(p.dateOfBirth)}</p>
              <p className="text-xs text-navy/70">{p.passportNumber ? `Passport or ID ${p.passportNumber}${p.passportExpiry ? `, until ${localDay(p.passportExpiry)}` : ""}` : "No passport or ID given"}</p>
              {p.ticketNumber && <p className="mt-1 font-mono text-[0.7rem] text-navy">Ticket {p.ticketNumber}</p>}
            </div>
            <div className="grid w-20 shrink-0 place-items-center border-l-2 border-dashed border-navy/30 bg-cream px-2 text-center">
              <div>
                <p className="font-display text-2xl font-extrabold italic leading-none text-navy">{p.type === "infant" ? "LAP" : `+${p.extraBags}`}</p>
                <p className="mt-1 text-[0.6rem] font-bold uppercase tracking-[0.12em] text-navy/60">{p.type === "infant" ? "on a lap" : p.extraBags === 1 ? "extra bag" : "extra bags"}</p>
                {p.extraBagsWeightKg ? <p className="text-[0.65rem] font-semibold text-navy/70">{p.extraBagsWeightKg} kg</p> : null}
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * FLT-21: the price as a till receipt that prints out of a slot as the page
 * opens: fares by leg and passenger type, extra baggage, and the total. The
 * figures are the backend's own.
 */
export function Receipt({ booking, children }: { booking: FlightBookingDetail; children?: ReactNode }) {
  const { price, passengerCounts: counts } = booking;
  const bags = booking.passengers.reduce((sum, p) => sum + p.extraBags, 0);
  return (
    <section aria-labelledby="receipt-title" className="relative">
      <div className="relative z-10 mx-auto h-4 w-[calc(100%+1rem)] -translate-x-2 border-[1.5px] border-navy bg-navy shadow-[0.3rem_0.3rem_0_var(--color-magenta)]" aria-hidden>
        <span className="absolute inset-x-6 top-1/2 h-1 -translate-y-1/2 bg-ink/60" />
      </div>
      {/* Above the slot's magenta shadow, so the paper comes out between the slot and its shadow */}
      <div className="relative z-20 overflow-hidden px-2">
        <div className="receipt print-out">
          <p className="text-center font-display text-xl font-extrabold italic tracking-[-0.03em]">contrail</p>
          <h2 id="receipt-title" className="text-center text-[0.65rem] font-bold uppercase tracking-[0.2em] text-navy/60">
            Booking receipt
          </h2>
          <p className="mt-1 text-center text-[0.65rem] uppercase tracking-[0.14em] text-navy/50">{booking.bookingReference ? `Ref ${booking.bookingReference}` : "Reference after payment"}</p>
          <div className="receipt-rule" />
          <ul className="space-y-3 text-sm">
            {price.segments.map((s) => (
              <li key={s.flightNumber}>
                <p className="flex justify-between gap-3 font-semibold">
                  <span>
                    {s.flightNumber} · {s.cabinClass}
                  </span>
                  <span className="whitespace-nowrap tabular-nums">{money(s.fareTotal, price.currency)}</span>
                </p>
                <ul className="text-xs text-navy/60">
                  <li>
                    {plural(counts.adults, "adult")} × {money(s.farePerPassenger.adult, price.currency)}
                  </li>
                  {counts.children > 0 && (
                    <li>
                      {plural(counts.children, "child", "children")} × {money(s.farePerPassenger.child, price.currency)}
                    </li>
                  )}
                  {counts.infants > 0 && (
                    <li>
                      {plural(counts.infants, "infant")} × {money(s.farePerPassenger.infant, price.currency)}
                    </li>
                  )}
                </ul>
              </li>
            ))}
            <li className="flex justify-between gap-3">
              <span>
                <span className="font-semibold">Extra baggage</span>
                <span className="block text-xs text-navy/60">{bags ? `${plural(bags, "bag")} on every leg` : "None added"}</span>
              </span>
              <span className="whitespace-nowrap tabular-nums">{money(price.baggageTotal, price.currency)}</span>
            </li>
          </ul>
          <div className="receipt-rule" />
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-[0.7rem] font-bold uppercase tracking-[0.16em]">Total</span>
            <span className="font-display text-3xl font-extrabold italic tracking-[-0.03em] tabular-nums">{money(price.totalPrice, price.currency)}</span>
          </p>
          {children && <div className="mt-5">{children}</div>}
          <p className="mt-5 text-center text-[0.6rem] uppercase tracking-[0.2em] text-navy/40">Thank you for flying with us</p>
        </div>
      </div>
    </section>
  );
}

/** FLT-21: fares by leg and passenger type, extra baggage, and the total. */
export function Price({ booking }: { booking: FlightBookingDetail }) {
  const { price, passengerCounts: counts } = booking;
  const bags = booking.passengers.reduce((sum, p) => sum + p.extraBags, 0);
  return (
    <section className="panel p-5" aria-labelledby="price-title">
      <h2 id="price-title" className={ui.subtitle}>
        Price
      </h2>
      <table className={`${ui.table} mt-3`}>
        <tbody>
          {price.segments.map((s) => (
            <tr key={s.flightNumber}>
              <td className={ui.td}>
                <p className="font-semibold">
                  {s.flightNumber} · {s.cabinClass}
                </p>
                <ul className="text-xs text-navy/60">
                  {[
                    `${plural(counts.adults, "adult")} × ${money(s.farePerPassenger.adult, price.currency)}`,
                    counts.children ? `${plural(counts.children, "child", "children")} × ${money(s.farePerPassenger.child, price.currency)}` : "",
                    counts.infants ? `${plural(counts.infants, "infant")} × ${money(s.farePerPassenger.infant, price.currency)}` : "",
                  ]
                    .filter(Boolean)
                    .map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                </ul>
              </td>
              <td className={`${ui.td} whitespace-nowrap text-right align-top`}>{money(s.fareTotal, price.currency)}</td>
            </tr>
          ))}
          <tr>
            <td className={ui.td}>
              <p className="font-semibold">Extra baggage</p>
              <p className="text-xs text-navy/60">{bags ? `${plural(bags, "bag")} on every leg` : "None added"}</p>
            </td>
            <td className={`${ui.td} whitespace-nowrap text-right align-top`}>{money(price.baggageTotal, price.currency)}</td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <td className="px-3 pt-4 font-display text-lg font-extrabold italic text-navy">Total</td>
            <td className="px-3 pt-4 text-right">
              <span className={ui.stat}>{money(price.totalPrice, price.currency)}</span>
            </td>
          </tr>
        </tfoot>
      </table>
    </section>
  );
}
