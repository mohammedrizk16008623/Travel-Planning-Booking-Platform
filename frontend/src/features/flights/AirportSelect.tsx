import type { Airport } from "./types";
import { flightUi as ui } from "./ui";

export function AirportSelect({
  airports,
  label,
  name,
  defaultValue = "",
  disabled = false,
}: {
  airports: Airport[];
  label: string;
  name: string;
  defaultValue?: string;
  disabled?: boolean;
}) {
  return <label className={ui.label}>{label}
    <select name={name} required disabled={disabled} defaultValue={defaultValue} className={ui.input}>
      <option value="">Select airport</option>
      {airports.map((airport) => <option key={airport.iata} value={airport.iata}>
        {airport.iata} - {airport.name} ({airport.cityId}, {airport.countryCode})
      </option>)}
    </select>
  </label>;
}
