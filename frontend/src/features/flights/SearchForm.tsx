import "@/features/flight-bookings/components/motion.css";
import "@/features/flight-bookings/components/poster2d.css";

import Image from "next/image";

import type { Airport } from "./types";
import type { NormalizedFlightSearch } from "./search";
import { AirportSelect } from "./AirportSelect";
import { flightUi as ui } from "./ui";

/**
 * FLT-11, FLT-12, FLT-15: the search, laid out like a ticket. The route on
 * top, the date and the travellers under a perforation, and the price and
 * sort filters folded away until they are wanted (open when one is set).
 */
export function SearchForm({ airports, values }: { airports: Airport[]; values: NormalizedFlightSearch }) {
  const refined = Boolean(values.minPrice || values.maxPrice || values.sortBy !== "departureTime");
  return <form action="/flights" method="get" className="dossier-sheet ribbon-pause rise-in">
    <div aria-hidden className="ribbon-airmail border-b-[1.5px] border-navy" />
    <div className="space-y-6 p-5 sm:p-7">
      <div className="grid items-end gap-5 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
        <AirportSelect airports={airports} label="From" name="from" defaultValue={values.departureAirport} light />
        <Image src="/sprites/planes/plane-side.webp" alt="" width={77} height={24} className="mx-auto hidden h-auto w-16 pb-2 md:block" />
        <AirportSelect airports={airports} label="To" name="to" defaultValue={values.arrivalAirport} light />
      </div>
      <div className="grid grid-cols-2 gap-x-5 gap-y-5 border-t-[1.5px] border-dashed border-navy/30 pt-5 lg:grid-cols-[1.2fr_1.2fr_0.6fr_0.6fr_0.6fr_1.1fr]">
        <label className={ui.label}>Departure<input name="depart" type="date" required defaultValue={values.departureDate} className={ui.input} /></label>
        <label className={ui.label}>Return <span className="normal-case tracking-normal text-navy/45">(optional)</span><input name="return" type="date" min={values.departureDate || undefined} defaultValue={values.returnDate} className={ui.input} /></label>
        <label className={ui.label}>Adults<input name="adults" type="number" inputMode="numeric" min="1" max="9" required defaultValue={values.adults} className={ui.input} /></label>
        <label className={ui.label}>Children<input name="children" type="number" inputMode="numeric" min="0" max="8" required defaultValue={values.children} className={ui.input} /></label>
        <label className={ui.label}>Infants<input name="infants" type="number" inputMode="numeric" min="0" max="9" required defaultValue={values.infants} className={ui.input} /></label>
        <label className={ui.label}>Cabin<select name="cabin" defaultValue={values.cabinClass} className={ui.input}><option value="">Any cabin</option><option>Economy</option><option>Premium Economy</option><option>Business</option><option>First</option></select></label>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-5 border-t-[1.5px] border-dashed border-navy/30 pt-5">
        <details open={refined} className="group min-w-0 flex-1 basis-72">
          <summary className="inline-flex cursor-pointer list-none items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-navy/70 hover:text-magenta-deep [&::-webkit-details-marker]:hidden">
            <svg aria-hidden viewBox="0 0 12 12" className="size-3 transition-transform group-open:rotate-90"><path d="M4 2l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>
            Price and sorting
          </summary>
          <div className="mt-4 grid grid-cols-2 gap-5 sm:grid-cols-3">
            <label className={ui.label}>Lowest price<input name="minPrice" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Any" defaultValue={values.minPrice} className={ui.input} /></label>
            <label className={ui.label}>Highest price<input name="maxPrice" type="number" inputMode="decimal" min="0" step="0.01" placeholder="Any" defaultValue={values.maxPrice} className={ui.input} /></label>
            <label className={`${ui.label} col-span-2 sm:col-span-1`}>Sort by<select name="sortBy" defaultValue={values.sortBy} className={ui.input}><option value="departureTime">Departure time</option><option value="price">Price</option><option value="duration">Duration</option></select></label>
          </div>
        </details>
        <button type="submit" className="btn-slant w-full sm:w-auto"><span>Search flights</span></button>
      </div>
    </div>
  </form>;
}
