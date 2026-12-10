export const ROOM_TYPES = ["Single", "Double", "Twin", "Suite", "Deluxe", "Family"] as const;
export type RoomType = (typeof ROOM_TYPES)[number];

export interface CancellationTier {
  daysBeforeCheckIn: number;
  refundPercentage: number;
}

export interface HotelPolicy {
  checkInTime: string;
  checkOutTime: string;
  cancellationTiers: CancellationTier[];
  updatedAt?: string;
}

/** Fields every hotel response shares (GET /api/hotels/search, /:id, /mine). */
export interface HotelProfile {
  _id: string;
  name: string;
  address: string;
  cityId: string;
  countryCode: string;
  description: string;
  photos: string[];
  starClass: number;
  amenities: string[];
  policy?: HotelPolicy;
  averageRating: number | null;
  ratingsCount: number;
  isActive: boolean;
  currency: string;
}

export interface HotelSearchResult extends HotelProfile {
  cheapestRoomPricePerNight: number;
  availableRoomCount: number;
  nights: number;
}

export interface Paged<T> {
  items: T[];
  meta: { page: number; pageSize: number; totalItems: number; totalPages: number };
}

export interface AvailableRoom {
  roomId: string;
  roomNumber: string;
  type: RoomType;
  beds: number;
  maxOccupancy: number;
  pricePerNight: number;
  nights: number;
  totalStayPrice: number;
  currency: string;
}

export interface HotelDetails extends HotelProfile {
  availableRooms?: AvailableRoom[];
  availableRoomsPagination?: Paged<AvailableRoom>["meta"];
}

export interface AvailabilityRange {
  _id: string;
  type: "BOOKABLE" | "BLOCKED";
  startDate: string;
  endDate: string;
  reason: string | null;
}

export interface ManagedRoom {
  _id: string;
  roomNumber: string;
  type: RoomType;
  beds: number;
  maxOccupancy: number;
  pricePerNight: number;
  isActive: boolean;
  hasBeenReserved: boolean;
  ranges: AvailabilityRange[];
}

export interface ManagedHotel extends HotelProfile {
  rooms: ManagedRoom[];
}

export interface RoomStatus {
  roomId: string;
  roomNumber: string;
  type: RoomType;
  isActive: boolean;
  status: "Available" | "Booked" | "Blocked";
  reservationReferences: string[];
  blockedRanges: { startDate: string; endDate: string; reason?: string }[];
}
