import Image from "next/image";

import { localClock, localDay, plural, postcardFor } from "../format";
import type { FlightTicket } from "../types";
import "./boarding-pass.css";

type Leg = FlightTicket["flights"][number];

/**
 * FLT-23: one flat boarding pass per flight, in the look of the home page's
 * kiosk pass (components/checkout/passArt.ts) but drawn in HTML and CSS: a
 * cream sheet, ink rules, a torn stub. The destination's postcard from the
 * home page sits on the pass when there is one.
 */
export function BoardingPass({ ticket, leg, index }: { ticket: FlightTicket; leg: Leg; index: number }) {
  const card = postcardFor(leg.destination.iata);
  return (
    <article className="pass" aria-label={`Boarding pass for ${leg.flightNumber}`}>
      <div className="pass-main">
        <header className="pass-head">
          <span className="pass-mark">contrail</span>
          <span className="pass-kind">{ticket.flights.length === 2 ? (index === 0 ? "Outbound" : "Return") : "Boarding pass"}</span>
        </header>

        <div className="pass-route">
          <div>
            <p className="pass-code">{leg.origin.iata}</p>
            <p className="pass-city">{leg.origin.city ?? leg.origin.name}</p>
          </div>
          <Image src="/sprites/planes/plane-side.webp" alt="" width={96} height={30} className="pass-plane" />
          <div className="text-right">
            <p className="pass-code">{leg.destination.iata}</p>
            <p className="pass-city">{leg.destination.city ?? leg.destination.name}</p>
          </div>
        </div>

        <dl className="pass-facts">
          <Fact label="Flight" value={leg.flightNumber} />
          <Fact label="Date" value={localDay(leg.departureLocal.date)} />
          <Fact label="Departs" value={localClock(leg.departureLocal)} />
          <Fact label="Arrives" value={`${localClock(leg.arrivalLocal)}${leg.arrivalLocal.date !== leg.departureLocal.date ? `, ${localDay(leg.arrivalLocal.date)}` : ""}`} />
          <Fact label="Cabin" value={leg.cabinClass} />
          <Fact label="Bags" value={`${plural(leg.baggageAllowance.includedBags, "bag")} × ${leg.baggageAllowance.maxKgPerBag} kg`} />
        </dl>

        <p className="pass-airline">{leg.airline.name}</p>
        {card && <Image src={card} alt="" width={160} height={110} className="pass-card" />}
      </div>

      <div className="pass-stub">
        <p className="pass-label">Booking reference</p>
        <p className="pass-ref">{ticket.bookingReference}</p>
        <ul className="pass-people">
          {ticket.passengers.map((p, i) => {
            const seat = leg.seats.find((s) => s.passengerIndex === i)?.seat;
            return (
              <li key={p.ticketNumber}>
                <span className="pass-name">{p.name}</span>
                <span className="pass-ticket">
                  {p.ticketNumber}
                  {seat ? ` · seat ${seat}` : ""}
                  {p.extraBags ? ` · +${p.extraBags} bag${p.extraBags === 1 ? "" : "s"}` : ""}
                  {p.extraBagsWeightKg ? ` (${p.extraBagsWeightKg} kg)` : ""}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="pass-bars" aria-hidden />
      </div>
    </article>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="pass-label">{label}</dt>
      <dd className="pass-value">{value}</dd>
    </div>
  );
}
