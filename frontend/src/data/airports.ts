// Coordinates used by the home page globe. Airport choices and identifiers
// come from the backend; this catalogue only supplies the visual position for
// an official airport with the same IATA code.

export type Airport = {
  /** IATA code */
  code: string;
  name: string;
  city: string;
  country: string;
  /** Degrees north and east */
  lat: number;
  lon: number;
};

export type AirportRecord = {
  iata: string;
  name: string;
  cityId: string;
  countryCode: string;
  timeZone: string;
};

const ROWS: [code: string, name: string, city: string, country: string, lat: number, lon: number][] = [
  // Africa and the Middle East
  ["CAI", "Cairo International", "Cairo", "Egypt", 30.12, 31.41],
  ["HRG", "Hurghada International", "Hurghada", "Egypt", 27.18, 33.8],
  ["SSH", "Sharm El Sheikh International", "Sharm El Sheikh", "Egypt", 27.98, 34.39],
  ["CMN", "Mohammed V International", "Casablanca", "Morocco", 33.37, -7.59],
  ["ALG", "Houari Boumediene", "Algiers", "Algeria", 36.69, 3.22],
  ["TUN", "Tunis Carthage", "Tunis", "Tunisia", 36.85, 10.23],
  ["LOS", "Murtala Muhammed International", "Lagos", "Nigeria", 6.58, 3.32],
  ["ACC", "Kotoka International", "Accra", "Ghana", 5.61, -0.17],
  ["DSS", "Blaise Diagne International", "Dakar", "Senegal", 14.67, -17.07],
  ["ADD", "Bole International", "Addis Ababa", "Ethiopia", 8.98, 38.8],
  ["NBO", "Jomo Kenyatta International", "Nairobi", "Kenya", -1.32, 36.93],
  ["JNB", "O. R. Tambo International", "Johannesburg", "South Africa", -26.14, 28.25],
  ["CPT", "Cape Town International", "Cape Town", "South Africa", -33.97, 18.6],
  ["DXB", "Dubai International", "Dubai", "United Arab Emirates", 25.25, 55.36],
  ["AUH", "Zayed International", "Abu Dhabi", "United Arab Emirates", 24.43, 54.65],
  ["DOH", "Hamad International", "Doha", "Qatar", 25.27, 51.61],
  ["RUH", "King Khalid International", "Riyadh", "Saudi Arabia", 24.96, 46.7],
  ["JED", "King Abdulaziz International", "Jeddah", "Saudi Arabia", 21.68, 39.16],
  ["AMM", "Queen Alia International", "Amman", "Jordan", 31.72, 35.99],
  ["BEY", "Rafic Hariri International", "Beirut", "Lebanon", 33.82, 35.49],
  ["IST", "Istanbul Airport", "Istanbul", "Türkiye", 41.26, 28.74],
  // Europe
  ["LHR", "Heathrow", "London", "United Kingdom", 51.47, -0.45],
  ["CDG", "Charles de Gaulle", "Paris", "France", 49.01, 2.55],
  ["AMS", "Schiphol", "Amsterdam", "Netherlands", 52.31, 4.76],
  ["FRA", "Frankfurt Airport", "Frankfurt", "Germany", 50.04, 8.56],
  ["MUC", "Munich Airport", "Munich", "Germany", 48.35, 11.79],
  ["BER", "Berlin Brandenburg", "Berlin", "Germany", 52.36, 13.5],
  ["MAD", "Adolfo Suárez Madrid–Barajas", "Madrid", "Spain", 40.5, -3.57],
  ["BCN", "Josep Tarradellas Barcelona–El Prat", "Barcelona", "Spain", 41.3, 2.08],
  ["LIS", "Humberto Delgado", "Lisbon", "Portugal", 38.77, -9.13],
  ["FCO", "Leonardo da Vinci–Fiumicino", "Rome", "Italy", 41.8, 12.25],
  ["MXP", "Malpensa", "Milan", "Italy", 45.63, 8.72],
  ["ZRH", "Zurich Airport", "Zurich", "Switzerland", 47.46, 8.55],
  ["VIE", "Vienna International", "Vienna", "Austria", 48.11, 16.57],
  ["ATH", "Eleftherios Venizelos", "Athens", "Greece", 37.94, 23.94],
  ["CPH", "Copenhagen Airport", "Copenhagen", "Denmark", 55.62, 12.65],
  ["ARN", "Stockholm Arlanda", "Stockholm", "Sweden", 59.65, 17.92],
  ["OSL", "Oslo Gardermoen", "Oslo", "Norway", 60.19, 11.1],
  ["HEL", "Helsinki-Vantaa", "Helsinki", "Finland", 60.32, 24.96],
  ["DUB", "Dublin Airport", "Dublin", "Ireland", 53.42, -6.27],
  ["KEF", "Keflavík International", "Reykjavík", "Iceland", 63.99, -22.61],
  ["WAW", "Warsaw Chopin", "Warsaw", "Poland", 52.17, 20.97],
  ["PRG", "Václav Havel Airport", "Prague", "Czechia", 50.1, 14.26],
  ["SVO", "Sheremetyevo", "Moscow", "Russia", 55.97, 37.41],
  // Asia and the Pacific
  ["DEL", "Indira Gandhi International", "Delhi", "India", 28.56, 77.1],
  ["BOM", "Chhatrapati Shivaji Maharaj International", "Mumbai", "India", 19.09, 72.87],
  ["BLR", "Kempegowda International", "Bengaluru", "India", 13.2, 77.71],
  ["KHI", "Jinnah International", "Karachi", "Pakistan", 24.91, 67.16],
  ["CMB", "Bandaranaike International", "Colombo", "Sri Lanka", 7.18, 79.88],
  ["MLE", "Velana International", "Malé", "Maldives", 4.19, 73.53],
  ["BKK", "Suvarnabhumi", "Bangkok", "Thailand", 13.69, 100.75],
  ["SIN", "Changi", "Singapore", "Singapore", 1.36, 103.99],
  ["KUL", "Kuala Lumpur International", "Kuala Lumpur", "Malaysia", 2.75, 101.71],
  ["CGK", "Soekarno–Hatta International", "Jakarta", "Indonesia", -6.13, 106.66],
  ["DPS", "Ngurah Rai International", "Denpasar", "Indonesia", -8.75, 115.17],
  ["MNL", "Ninoy Aquino International", "Manila", "Philippines", 14.51, 121.02],
  ["SGN", "Tan Son Nhat International", "Ho Chi Minh City", "Vietnam", 10.82, 106.65],
  ["HKG", "Hong Kong International", "Hong Kong", "China", 22.31, 113.91],
  ["PVG", "Shanghai Pudong International", "Shanghai", "China", 31.14, 121.81],
  ["PEK", "Beijing Capital International", "Beijing", "China", 40.08, 116.58],
  ["TPE", "Taiwan Taoyuan International", "Taipei", "Taiwan", 25.08, 121.23],
  ["ICN", "Incheon International", "Seoul", "South Korea", 37.46, 126.44],
  ["HND", "Haneda", "Tokyo", "Japan", 35.55, 139.78],
  ["KIX", "Kansai International", "Osaka", "Japan", 34.43, 135.24],
  ["SYD", "Kingsford Smith", "Sydney", "Australia", -33.95, 151.18],
  ["MEL", "Melbourne Airport", "Melbourne", "Australia", -37.67, 144.84],
  ["PER", "Perth Airport", "Perth", "Australia", -31.94, 115.97],
  ["AKL", "Auckland Airport", "Auckland", "New Zealand", -37.01, 174.79],
  ["NAN", "Nadi International", "Nadi", "Fiji", -17.76, 177.44],
  ["HNL", "Daniel K. Inouye International", "Honolulu", "United States", 21.32, -157.92],
  // The Americas
  ["JFK", "John F. Kennedy International", "New York", "United States", 40.64, -73.78],
  ["BOS", "Logan International", "Boston", "United States", 42.36, -71.01],
  ["IAD", "Washington Dulles International", "Washington", "United States", 38.95, -77.46],
  ["ATL", "Hartsfield–Jackson Atlanta International", "Atlanta", "United States", 33.64, -84.43],
  ["MIA", "Miami International", "Miami", "United States", 25.79, -80.29],
  ["ORD", "O'Hare International", "Chicago", "United States", 41.98, -87.9],
  ["DFW", "Dallas Fort Worth International", "Dallas", "United States", 32.9, -97.04],
  ["DEN", "Denver International", "Denver", "United States", 39.86, -104.67],
  ["LAS", "Harry Reid International", "Las Vegas", "United States", 36.08, -115.15],
  ["LAX", "Los Angeles International", "Los Angeles", "United States", 33.94, -118.41],
  ["SFO", "San Francisco International", "San Francisco", "United States", 37.62, -122.38],
  ["SEA", "Seattle–Tacoma International", "Seattle", "United States", 47.45, -122.31],
  ["ANC", "Ted Stevens Anchorage International", "Anchorage", "United States", 61.17, -149.99],
  ["YYZ", "Toronto Pearson International", "Toronto", "Canada", 43.68, -79.63],
  ["YUL", "Montréal–Trudeau International", "Montréal", "Canada", 45.47, -73.74],
  ["YVR", "Vancouver International", "Vancouver", "Canada", 49.19, -123.18],
  ["MEX", "Benito Juárez International", "Mexico City", "Mexico", 19.44, -99.07],
  ["CUN", "Cancún International", "Cancún", "Mexico", 21.04, -86.87],
  ["HAV", "José Martí International", "Havana", "Cuba", 22.99, -82.41],
  ["PTY", "Tocumen International", "Panama City", "Panama", 9.07, -79.38],
  ["BOG", "El Dorado International", "Bogotá", "Colombia", 4.7, -74.15],
  ["LIM", "Jorge Chávez International", "Lima", "Peru", -12.02, -77.11],
  ["GRU", "São Paulo/Guarulhos International", "São Paulo", "Brazil", -23.44, -46.47],
  ["GIG", "Rio de Janeiro/Galeão International", "Rio de Janeiro", "Brazil", -22.81, -43.25],
  ["EZE", "Ministro Pistarini International", "Buenos Aires", "Argentina", -34.82, -58.54],
  ["SCL", "Arturo Merino Benítez International", "Santiago", "Chile", -33.39, -70.79],
];

export const AIRPORTS: Airport[] = ROWS.map(([code, name, city, country, lat, lon]) => ({ code, name, city, country, lat, lon }));

export const airportByCode = (code: string, airports = AIRPORTS) => airports.find((a) => a.code === code.toUpperCase()) ?? null;

const title = (value: string) => value.replace(/[-_]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

/** Official API airports enriched with coordinates used by the decorative globe. */
export function homeAirports(records: AirportRecord[]): Airport[] {
  const coordinates = new Map(AIRPORTS.map((airport) => [airport.code, airport]));
  const joined = records.flatMap((record) => {
    const visual = coordinates.get(record.iata.toUpperCase());
    if (!visual) return [];
    return [{
      ...visual,
      code: record.iata.toUpperCase(),
      name: record.name,
      city: title(record.cityId),
      country: record.countryCode.toUpperCase(),
    }];
  });
  return joined.length ? joined : AIRPORTS;
}

const RAD = Math.PI / 180;

/** Angle between two points on the globe (radians) */
export function angleBetween(lat1: number, lon1: number, lat2: number, lon2: number) {
  const a =
    Math.sin(((lat2 - lat1) * RAD) / 2) ** 2 +
    Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(((lon2 - lon1) * RAD) / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** The airport nearest a point, if one lies within `within` radians of it */
export function nearestAirport(lat: number, lon: number, within = 0.3): Airport | null {
  let best: Airport | null = null;
  let bestAngle = within;
  for (const a of AIRPORTS) {
    const angle = angleBetween(lat, lon, a.lat, a.lon);
    if (angle < bestAngle) {
      best = a;
      bestAngle = angle;
    }
  }
  return best;
}

/** Matches what someone typed in a field: a code, "City (CODE)" or a city name */
export function findAirport(text: string, airports = AIRPORTS): Airport | null {
  const q = text.trim().toLowerCase();
  if (!q) return null;
  const code = q.match(/\(([a-z]{3})\)\s*$/)?.[1] ?? (q.length === 3 ? q : null);
  if (code) {
    const byCode = airportByCode(code, airports);
    if (byCode) return byCode;
  }
  return airports.find((a) => a.city.toLowerCase() === q) ?? airports.find((a) => a.city.toLowerCase().startsWith(q)) ?? null;
}

export const airportLabel = (a: Airport) => `${a.city} (${a.code})`;

// Where a time zone's region flies from, when its city has no airport here
const REGION_HUB: Record<string, string> = {
  Africa: "CAI",
  America: "JFK",
  Asia: "DXB",
  Atlantic: "LIS",
  Australia: "SYD",
  Europe: "LHR",
  Indian: "DXB",
  Pacific: "AKL",
};
const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

/** A guess at the visitor's airport from their time zone ("Africa/Cairo"),
 * which the browser gives without asking: the zone's city if it has an airport
 * here, else the region's hub */
export function airportForTimeZone(zone: string, airports = AIRPORTS): Airport | null {
  const parts = zone.split("/");
  const city = plain(parts[parts.length - 1] ?? "");
  return (city && airports.find((a) => plain(a.city) === city)) || airportByCode(REGION_HUB[parts[0]] ?? "", airports) || airports[0] || null;
}
