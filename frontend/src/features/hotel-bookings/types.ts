export type BookingGroup = "upcoming" | "past" | "cancelled";

export interface BookingSummary {
  id: string;
  bookingReference: string | null;
  status: string;
  hotel: { id: string; name: string; cityId: string; countryCode: string };
  rooms: { roomId: string; roomNumber: string; roomType: string }[];
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  guests: { adults: number; children: number };
  totalPrice: number;
  currency: string | null;
}

export interface BookingList {
  group: BookingGroup;
  items: BookingSummary[];
  counts: Record<BookingGroup, number>;
  meta: { page: number; pageSize: number; totalItems: number; totalPages: number };
}