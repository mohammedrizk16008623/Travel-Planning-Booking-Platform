import type { Airport } from "./types";
import type { NormalizedFlightSearch } from "./search";
import { AirportSelect } from "./AirportSelect";
import { flightUi as ui } from "./ui";

export function SearchForm({ airports, values }: { airports: Airport[]; values: NormalizedFlightSearch }) {
  return <form action="/flights" method="get" className={`${ui.card} grid gap-4 md:grid-cols-2 xl:grid-cols-4`}>
    <AirportSelect airports={airports} label="From" name="from" defaultValue={values.departureAirport} />
    <AirportSelect airports={airports} label="To" name="to" defaultValue={values.arrivalAirport} />
    <label className={ui.label}>Departure date<input name="depart" type="date" required defaultValue={values.departureDate} className={ui.input} /></label>
    <label className={ui.label}>Return date (optional)<input name="return" type="date" min={values.departureDate || undefined} defaultValue={values.returnDate} className={ui.input} /></label>
    <label className={ui.label}>Adults<input name="adults" type="number" min="1" max="9" required defaultValue={values.adults} className={ui.input} /></label>
    <label className={ui.label}>Children<input name="children" type="number" min="0" max="8" required defaultValue={values.children} className={ui.input} /></label>
    <label className={ui.label}>Infants<input name="infants" type="number" min="0" max="9" required defaultValue={values.infants} className={ui.input} /></label>
    <label className={ui.label}>Cabin<select name="cabin" defaultValue={values.cabinClass} className={ui.input}><option value="">Any cabin</option><option>Economy</option><option>Premium Economy</option><option>Business</option><option>First</option></select></label>
    <label className={ui.label}>Minimum price<input name="minPrice" type="number" min="0" step="0.01" defaultValue={values.minPrice} className={ui.input} /></label>
    <label className={ui.label}>Maximum price<input name="maxPrice" type="number" min="0" step="0.01" defaultValue={values.maxPrice} className={ui.input} /></label>
    <label className={ui.label}>Sort by<select name="sortBy" defaultValue={values.sortBy} className={ui.input}><option value="departureTime">Departure time</option><option value="price">Price</option><option value="duration">Duration</option></select></label>
    <div className="flex items-end"><button type="submit" className="btn-slant w-full"><span>Search flights</span></button></div>
  </form>;
}
