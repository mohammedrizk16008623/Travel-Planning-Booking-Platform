import type { FlightLocalTime, PassengerCounts, PassengerType } from "./types";

/** Amounts arrive in major units (EGP 1,250.00). */
export function money(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-EG", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** "Mon 4 Jan 2027" from the airport-local date "2027-01-04" (no time zone shift). */
export function localDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!y || !m || !d) return date;
  return DAY.format(new Date(Date.UTC(y, m - 1, d)));
}

/** "14:05 (UTC+02:00)": always the airport's own clock (GEN-06). */
export function localClock(time: FlightLocalTime): string {
  return `${time.time} (UTC${time.utcOffset})`;
}

/** Flight details give "2027-01-04T14:05:00" in airport time. */
export function splitLocal(value: string): { date: string; time: string } {
  const [date, time = ""] = value.split("T");
  return { date, time: time.slice(0, 5) };
}

export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h ? `${h} h ${m.toString().padStart(2, "0")} min` : `${m} min`;
}

export function durationBetween(from: string, to: string): string {
  return duration((new Date(to).getTime() - new Date(from).getTime()) / 60_000);
}

export function travellers(counts: PassengerCounts): string {
  const parts = [
    plural(counts.adults, "adult"),
    counts.children ? plural(counts.children, "child", "children") : "",
    counts.infants ? plural(counts.infants, "infant") : "",
  ];
  return parts.filter(Boolean).join(", ");
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

export const PASSENGER_LABEL: Record<PassengerType, string> = {
  adult: "Adult",
  child: "Child (2 to 11)",
  infant: "Infant (under 2, on a lap)",
};

/** The order of passenger types the backend expects: adults, then children, then infants. */
export function passengerTypes(counts: PassengerCounts): PassengerType[] {
  return [
    ...Array<PassengerType>(counts.adults).fill("adult"),
    ...Array<PassengerType>(counts.children).fill("child"),
    ...Array<PassengerType>(counts.infants).fill("infant"),
  ];
}

/** "More than 7 days", "1 to 3 days" ... for cancellation tiers kept in hours. */
export function tierWindow(hours: number, next: number | undefined): string {
  const label = (h: number) => (h % 24 === 0 ? plural(h / 24, "day") : plural(h, "hour"));
  if (hours === 0 && next === undefined) return "Any time before departure";
  if (next === undefined) return `${label(hours)} or more before departure`;
  if (hours === 0) return `Less than ${label(next)} before departure`;
  return `${label(hours)} to ${label(next)} before departure`;
}

/** Destination postcards drawn for the home page (public/art/papers). */
const POSTCARDS = new Set(["CAI", "CDG", "DXB", "FCO", "HND", "IST", "JFK", "LHR"]);

export function postcardFor(iata: string): string | null {
  return POSTCARDS.has(iata) ? `/art/papers/${iata}.webp` : null;
}
