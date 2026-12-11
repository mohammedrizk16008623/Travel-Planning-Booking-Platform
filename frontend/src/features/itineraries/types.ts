/**
 * The itinerary API's responses, as the backend builds them
 * (backend/src/itineraries/*-view.ts and the services).
 */

export type Visibility = "private" | "public";

export type BudgetCategory = "food" | "accommodation" | "in_city_transport" | "activities";
export type SummaryCategory = BudgetCategory | "intercity_transport";
export type TransportMode = "flight" | "train" | "bus" | "car" | "ferry" | "other";

export const BUDGET_CATEGORIES: [BudgetCategory, string][] = [
  ["food", "Food"],
  ["accommodation", "Accommodation"],
  ["in_city_transport", "In-city transport"],
  ["activities", "Activities"],
];
export const SUMMARY_CATEGORIES: [SummaryCategory, string][] = [
  ...BUDGET_CATEGORIES,
  ["intercity_transport", "Intercity transport"],
];
export const TRANSPORT_MODES: [TransportMode, string][] = [
  ["flight", "Flight"],
  ["train", "Train"],
  ["bus", "Bus"],
  ["car", "Car"],
  ["ferry", "Ferry"],
  ["other", "Other"],
];

/** Days an itinerary may have (ITN-05) */
export const MAX_DAYS = 60;

export interface ClonedFrom {
  itineraryId: string;
  authorId: string;
  authorName: string;
}

/** ITN-03 list row */
export interface ItinerarySummary {
  id: string;
  title: string;
  countries: string[];
  startDate: string;
  endDate: string | null;
  dayCount: number;
  visibility: Visibility;
  isHidden: boolean;
  clonedFrom: ClonedFrom | null;
  createdAt: string;
  updatedAt: string;
}

export interface ItineraryPage {
  items: ItinerarySummary[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface Money {
  amount: number;
  currency: string;
}

export interface Activity {
  id: string;
  itineraryId: string;
  dayId: string;
  name: string;
  description: string;
  time: string | null;
  cost: Money | null;
  images: { id: string; url: string; mimeType: string; size: number }[];
}

export interface BudgetEntry {
  id: string;
  itineraryId: string;
  dayId: string;
  category: BudgetCategory;
  amount: number;
  currency: string;
  note: string;
}

export interface TransportCost {
  id: string;
  itineraryId: string;
  dayId: string;
  mode: TransportMode;
  fromCityId: string;
  toCityId: string;
  amount: number;
  currency: string;
  note: string;
}

export interface BookingLink {
  id: string;
  dayId: string;
  type: "hotel" | "flight";
  bookingId: string;
  bookingReference: string | null;
  label: string;
  amount: number;
  currency: string;
}

export interface Day {
  id: string;
  dayNumber: number;
  date: string;
  cityId: string;
  notes: string;
  activities: Activity[];
  budgetEntries: BudgetEntry[];
  transportCosts: TransportCost[];
  bookings: BookingLink[];
}

export interface CityGroup {
  cityId: string;
  firstDayNumber: number;
  lastDayNumber: number;
  dayCount: number;
  checkIn: string;
  checkOut: string;
  dayIds: string[];
}

export interface ItineraryDetail extends ItinerarySummary {
  days: Day[];
  cityGroups: CityGroup[];
}

/** ITN-21: a public itinerary, read-only, with its author */
export interface PublicItinerary extends ItineraryDetail {
  author: { id: string; name: string };
}

type CategoryTotals = Record<SummaryCategory, number>;

/** GET /itineraries/:id/budget-summary (ITN-09, ITN-14, ITN-18, ITN-27) */
export interface BudgetSummary {
  itineraryId: string;
  currency: string;
  total: number;
  byCategory: CategoryTotals;
  byDay: { dayId: string; dayNumber: number; date: string; cityId: string; total: number; byCategory: CategoryTotals }[];
  byCityGroup: { cityId: string; firstDayNumber: number; lastDayNumber: number; dayCount: number; subtotal: number }[];
  exchangeRates: {
    provider: string;
    rateDate: string;
    fetchedAt: string;
    stale: boolean;
    used: Record<string, number>;
  } | null;
  bookings: { currency: string; total: number; items: unknown[] };
}

export interface Country {
  code: string;
  name: string;
  currency: string;
}

export interface City {
  id: string;
  name: string;
  countryCode: string;
}

/** GET /airports (FLT-02) */
export interface Airport {
  iata: string;
  name: string;
  cityId: string;
  countryCode: string;
  timeZone: string;
}

/** GET /itineraries/:id/hotels (ITN-25): one hotel of the search */
export interface HotelResult {
  _id: string;
  name: string;
  address: string;
  starClass: number;
  averageRating?: number | null;
  cheapestRoomPricePerNight: number;
  currency: string;
  availableRoomCount: number;
  nights: number;
}

export interface HotelSearch {
  cityGroup: Omit<CityGroup, "dayIds">;
  hotels: { items: HotelResult[]; meta: { page: number; pageSize: number; totalItems: number; totalPages: number } };
}

/** GET /hotels/:id?checkIn&checkOut: the rooms free for the stay */
export interface HotelRooms {
  _id: string;
  name: string;
  currency: string;
  availableRooms?: {
    roomId: string;
    roomNumber: string;
    type: string;
    beds: number;
    maxOccupancy: number;
    pricePerNight: number;
    nights: number;
    totalStayPrice: number;
  }[];
  availableRoomsPagination?: { page: number; totalPages: number };
}

export interface FlightResult {
  id: string;
  flightNumber: string;
  departureAirport: string;
  arrivalAirport: string;
  departureTimeLocal: string;
  arrivalTimeLocal: string;
  airline: { id: string; code: string; name: string };
  currency: string;
  cabins: { id: string; cabinClass: string; price: number; availableSeats: number; totalFare?: number }[];
}

export interface FlightPage {
  items: FlightResult[];
  total: number;
  page?: number;
  totalPages?: number;
  message?: string;
}

/** GET /itineraries/:id/flights (ITN-26): one search per airport of the destination city */
export interface FlightSearch {
  searchContext: {
    cityId: string;
    tripType: "one-way" | "round-trip";
    originAirport: { iata: string; name: string };
    destinationAirports: { iata: string; name: string }[];
    departureDate: string;
    returnDate: string | null;
  };
  flights: {
    results: {
      arrivalAirport: string;
      search: (FlightPage & { tripType?: undefined }) | { tripType: "round-trip"; outbound: FlightPage; return: FlightPage; message?: string };
    }[];
  };
}

/** BON-02: what can be saved to favourites */
export type FavouriteType = "hotel" | "itinerary";

/** GET /favourites (BON-02): one saved hotel or public itinerary. An item that
 * is no longer available (hotel deactivated, itinerary made private, hidden
 * or deleted) stays listed with available: false */
export interface Favourite {
  type: FavouriteType;
  id: string;
  savedAt: string;
  available: boolean;
  hotel?: { name: string; cityId: string; countryCode: string; starClass: number; averageRating: number | null; photo: string | null } | null;
  itinerary?: { title: string; countries: string[]; startDate: string; days: number; authorId: string } | null;
}

export interface FavouritePage {
  items: Favourite[];
  meta: { page: number; pageSize: number; totalItems: number; totalPages: number };
}
