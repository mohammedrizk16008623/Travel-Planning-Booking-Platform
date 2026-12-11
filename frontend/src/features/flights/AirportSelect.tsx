import type { Airport } from "./types";
import { flightUi as ui } from "./ui";

/** FLT-02: an airport from the official list, shown as its code and name */
export function AirportSelect({
  airports,
  label,
  name,
  defaultValue = "",
  disabled = false,
  light = false,
}: {
  airports: Airport[];
  label: string;
  name: string;
  defaultValue?: string;
  disabled?: boolean;
  /** The search's ruled line in place of a box */
  light?: boolean;
}) {
  return <label className={ui.label}>{label}
    <select name={name} required disabled={disabled} defaultValue={defaultValue} className={light ? ui.route : ui.input}>
      <option value="">Choose an airport</option>
      {airports.map((airport) => <option key={airport.iata} value={airport.iata}>
        {airport.iata} · {airport.name} ({airport.countryCode})
      </option>)}
    </select>
  </label>;
}
