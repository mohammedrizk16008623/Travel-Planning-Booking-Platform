import type { Airport } from "./types";
import type { NormalizedFlightSearch } from "./search";
import { AirportSelect } from "./AirportSelect";
import { flightUi as ui } from "./ui";

export function SearchForm({ airports, values }: { airports: Airport[]; values: NormalizedFlightSearch }) {
  return <form action="/flights" method="get" className={`${ui.card} grid gap-4 md:grid-cols-2 xl:grid-cols-5`}>
    <AirportSelect airports={airports} label="From" name="from" defaultValue={values.departureAirport} />
    <AirportSelect airports={airports} label="To" name="to" defaultValue={values.arrivalAirport} />
    <label className={ui.label}>Departure date<input name="depart" type="date" required defaultValue={values.departureDate} className={ui.input} /></label>
    <label className={ui.label}>Adults<input name="adults" type="number" min="1" max="9" required defaultValue={values.adults} className={ui.input} /></label>
    <div className="flex items-end"><button type="submit" className="btn-slant w-full"><span>Search flights</span></button></div>
  </form>;
}
