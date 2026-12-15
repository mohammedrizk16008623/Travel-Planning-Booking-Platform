// The places to stay the city view shows, and the rooms in them.
//
// The places are real: OpenStreetMap's hotels, hostels, guest houses, motels
// and apartments near the city centre (data © OpenStreetMap contributors, ODbL),
// kept in data/hotels/{CODE}.json by tools/map/build_hotels.mjs, or read live
// from Overpass for a city with no file (app/api/hotels/[code]/route.ts).
//
// PLACEHOLDER DATA: the rooms, prices and availability are not. They are made
// up here, the same every time for the same place and dates, until the
// backend's hotel inventory (or a rates provider) is wired up.

export type PlaceKind = "hotel" | "hostel" | "guest_house" | "motel" | "apartment";

/** One place to stay, as the snapshot keeps it */
export type Place = {
  /** OpenStreetMap element: n, w or r and its number */
  id: string;
  name: string;
  kind: PlaceKind;
  /** Only when OpenStreetMap gives it */
  stars?: number;
  lat: number;
  lon: number;
  street?: string;
  rooms?: number;
};

export type Room = {
  id: string;
  name: string;
  bed: string;
  sleeps: number;
  /** Per night for one room */
  price: number;
  /** Rooms of this type left for the dates */
  left: number;
  perks: string[];
};

export type Stay = Omit<Place, "rooms"> & {
  /** The cheapest room that fits the search, per night; null when none does */
  from: number | null;
  rooms: Room[];
};

export type StaySearch = { checkIn: string; checkOut: string; guests: number; rooms: number };

export type CityStays = {
  code: string;
  city: string;
  country: string;
  centre: { lat: number; lon: number };
  /** The platform's one currency (PAY-04) */
  currency: "EGP";
  nights: number;
  search: StaySearch;
  /** Where the places came from */
  source: "snapshot" | "overpass";
  /** The rooms are made up (see the top of this file) */
  inventory: "demo";
  stays: Stay[];
};

export const KIND_LABEL: Record<PlaceKind, string> = {
  hotel: "Hotel",
  hostel: "Hostel",
  guest_house: "Guest house",
  motel: "Motel",
  apartment: "Apartments",
};

// The made-up price levels turned into pounds, rounded like a room rate
const EGP_PER_UNIT = 32;
const EGP_STEP = 50;

// A string's 32-bit FNV-1a hash, then a small generator seeded from it, so the
// made-up rooms are the same on every request
function hash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}
function seeded(text: string) {
  let s = hash(text) || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

// How dear a night is in each country, against the United States (rough)
const COST: Record<string, number> = {
  Egypt: 0.45, Morocco: 0.55, Algeria: 0.5, Tunisia: 0.5, Nigeria: 0.6, Ghana: 0.6, Senegal: 0.6, Ethiopia: 0.5,
  Kenya: 0.6, Tanzania: 0.6, "South Africa": 0.6, Turkey: 0.6, India: 0.45, Pakistan: 0.4, Bangladesh: 0.4,
  Indonesia: 0.5, Vietnam: 0.45, Thailand: 0.55, Philippines: 0.5, Malaysia: 0.55, Mexico: 0.65, Cuba: 0.6,
  Colombia: 0.55, Peru: 0.55, Brazil: 0.65, Argentina: 0.55, Chile: 0.7, Panama: 0.75,
  "United Arab Emirates": 1.15, Qatar: 1.05, Switzerland: 1.45, Norway: 1.25, Denmark: 1.2, "United Kingdom": 1.2,
  France: 1.1, Singapore: 1.25, Japan: 0.95, "Hong Kong": 1.15, Iceland: 1.3,
};

const BASE: Record<PlaceKind, number> = { hotel: 105, hostel: 28, guest_house: 58, motel: 70, apartment: 95 };
const BY_STARS = [0, 48, 64, 92, 150, 270];

type RoomKind = { name: string; bed: string; sleeps: number; times: number; minStars?: number };
const ROOMS: Record<PlaceKind, RoomKind[]> = {
  hotel: [
    { name: "Standard double", bed: "1 double bed", sleeps: 2, times: 1 },
    { name: "Twin room", bed: "2 single beds", sleeps: 2, times: 1.02 },
    { name: "Deluxe king", bed: "1 king bed", sleeps: 2, times: 1.3 },
    { name: "Family room", bed: "1 double, 2 singles", sleeps: 4, times: 1.65 },
    { name: "Junior suite", bed: "1 king bed, sofa bed", sleeps: 3, times: 2.1, minStars: 4 },
  ],
  hostel: [
    { name: "Bed in a mixed dorm", bed: "1 bunk bed", sleeps: 1, times: 1 },
    { name: "Bed in a women's dorm", bed: "1 bunk bed", sleeps: 1, times: 1.1 },
    { name: "Private double", bed: "1 double bed", sleeps: 2, times: 2.6 },
  ],
  guest_house: [
    { name: "Double room", bed: "1 double bed", sleeps: 2, times: 1 },
    { name: "Triple room", bed: "1 double, 1 single", sleeps: 3, times: 1.35 },
  ],
  motel: [
    { name: "Queen room", bed: "1 queen bed", sleeps: 2, times: 1 },
    { name: "Two queens", bed: "2 queen beds", sleeps: 4, times: 1.3 },
  ],
  apartment: [
    { name: "Studio", bed: "1 double bed", sleeps: 2, times: 1 },
    { name: "One-bedroom apartment", bed: "1 king bed, sofa bed", sleeps: 4, times: 1.5 },
    { name: "Two-bedroom apartment", bed: "2 doubles, sofa bed", sleeps: 6, times: 2.2 },
  ],
};
const PERKS = ["Free cancellation", "Breakfast included", "Pay at the property", "City view", "Free Wi-Fi"];

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** The search with every field filled and sane: dates from today if missing */
export function tidySearch(raw: Partial<Record<keyof StaySearch, string | number | null>>): StaySearch {
  const today = new Date(isoDay(new Date()));
  const date = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(v) : null);
  let inDay = date(raw.checkIn) ?? new Date(today.getTime() + 14 * DAY);
  if (inDay < today) inDay = today;
  let outDay = date(raw.checkOut) ?? new Date(inDay.getTime() + 3 * DAY);
  if (outDay <= inDay) outDay = new Date(inDay.getTime() + DAY);
  if (outDay.getTime() - inDay.getTime() > 30 * DAY) outDay = new Date(inDay.getTime() + 30 * DAY);
  const whole = (v: unknown, lo: number, hi: number, fallback: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= lo ? Math.min(n, hi) : fallback;
  };
  return { checkIn: isoDay(inDay), checkOut: isoDay(outDay), guests: whole(raw.guests, 1, 8, 2), rooms: whole(raw.rooms, 1, 4, 1) };
}

export const nightsOf = (s: StaySearch) => Math.round((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / DAY);

/** The made-up rooms of one place for a search */
export function roomsFor(place: Place, country: string, search: StaySearch): Stay {
  // The place's own character stays the same; what is left changes with the dates
  const own = seeded(place.id);
  const forDates = seeded(`${place.id}|${search.checkIn}|${search.checkOut}`);
  const stars = place.stars ?? 0;
  const base =
    (place.kind === "hotel" && stars ? BY_STARS[stars] : BASE[place.kind]) * (COST[country] ?? 1) * (0.82 + own() * 0.45);
  // Fridays and Saturdays cost a little more
  let weekend = 0;
  const nights = nightsOf(search);
  for (let i = 0; i < nights; i++) {
    const day = new Date(Date.parse(search.checkIn) + i * DAY).getUTCDay();
    if (day === 5 || day === 6) weekend++;
  }
  const dateTimes = 1 + (0.12 * weekend) / Math.max(1, nights) + (forDates() - 0.5) * 0.1;
  const soldOut = forDates() < 0.1;
  const rooms: Room[] = [];
  for (const [i, kind] of ROOMS[place.kind].entries()) {
    if (kind.minStars && stars < kind.minStars) continue;
    if (i > 0 && own() < 0.25) continue;
    const perks = PERKS.filter(() => own() < 0.35).slice(0, 2);
    const left = soldOut ? 0 : Math.max(0, Math.floor(forDates() * 7) - 1);
    rooms.push({
      id: `${place.id}-${i}`,
      name: kind.name,
      bed: kind.bed,
      sleeps: kind.sleeps,
      price: EGP_STEP * Math.round((Math.max(12, base * kind.times * dateTimes) * EGP_PER_UNIT) / EGP_STEP),
      left,
      perks,
    });
  }
  const open = rooms.filter((r) => roomFits(place, r, search));
  const from = open.length ? Math.min(...open.map((r) => r.price)) : null;
  // The snapshot's room count gives way to the rooms themselves
  return { ...place, from, rooms };
}

/** Whether a room can take the search's guests in the search's rooms. A dorm
 * bed takes one guest, so a group books one bed each. */
export function roomFits(place: Pick<Place, "kind">, room: Room, search: Pick<StaySearch, "guests" | "rooms">) {
  if (place.kind === "hostel" && room.sleeps === 1) return room.left >= search.guests;
  return room.left >= search.rooms && room.sleeps * search.rooms >= search.guests;
}
