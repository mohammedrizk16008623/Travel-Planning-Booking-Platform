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
    <article className="boarding" aria-label={`Boarding pass for ${leg.flightNumber}`}>
      <div className="boarding-main">
        <header className="boarding-head">
          <span className="boarding-mark">contrail</span>
          <span className="boarding-kind">{ticket.flights.length === 2 ? (index === 0 ? "Outbound" : "Return") : "Boarding pass"}</span>
        </header>

        <div className="boarding-route">
          <div>
            <p className="boarding-code">{leg.origin.iata}</p>
            <p className="boarding-city">{leg.origin.city ?? leg.origin.name}</p>
          </div>
          <Image src="/sprites/planes/plane-side.webp" alt="" width={96} height={30} className="boarding-plane" />
          <div className="text-right">
            <p className="boarding-code">{leg.destination.iata}</p>
            <p className="boarding-city">{leg.destination.city ?? leg.destination.name}</p>
          </div>
        </div>

        <dl className="boarding-facts">
          <Fact label="Flight" value={leg.flightNumber} />
          <Fact label="Date" value={localDay(leg.departureLocal.date)} />
          <Fact label="Departs" value={localClock(leg.departureLocal)} />
          <Fact label="Arrives" value={`${localClock(leg.arrivalLocal)}${leg.arrivalLocal.date !== leg.departureLocal.date ? `, ${localDay(leg.arrivalLocal.date)}` : ""}`} />
          <Fact label="Cabin" value={leg.cabinClass} />
          <Fact label="Bags" value={`${plural(leg.baggageAllowance.includedBags, "bag")} × ${leg.baggageAllowance.maxKgPerBag} kg`} />
        </dl>

        <p className="boarding-airline">{leg.airline.name}</p>
        {card && <Image src={card} alt="" width={160} height={110} className="boarding-postcard" />}
      </div>

      <div className="boarding-stub">
        <p className="boarding-label">Booking reference</p>
        <p className="boarding-ref">{ticket.bookingReference}</p>
        <ul className="boarding-people">
          {ticket.passengers.map((p, i) => {
            const seat = leg.seats.find((s) => s.passengerIndex === i)?.seat;
            return (
              <li key={p.ticketNumber}>
                <span className="boarding-name">{p.name}</span>
                <span className="boarding-ticket">
                  {p.ticketNumber}
                  {seat ? ` · seat ${seat}` : ""}
                  {p.extraBags ? ` · +${p.extraBags} bag${p.extraBags === 1 ? "" : "s"}` : ""}
                  {p.extraBagsWeightKg ? ` (${p.extraBagsWeightKg} kg)` : ""}
                </span>
              </li>
            );
          })}
        </ul>
        <div className="boarding-bars" aria-hidden />
      </div>
    </article>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="boarding-label">{label}</dt>
      <dd className="boarding-value">{value}</dd>
    </div>
  );
}
