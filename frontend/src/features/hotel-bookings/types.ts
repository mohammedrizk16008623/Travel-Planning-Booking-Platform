export type BookingGroup = "upcoming" | "pending" | "past" | "cancelled";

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

export interface BookingDetail extends Omit<BookingSummary, "hotel" | "rooms"> {
  hotel: BookingSummary["hotel"] & {
    address?: string;
    checkInTime?: string;
    checkOutTime?: string;
  };
  rooms: {
    roomId: string;
    roomNumber: string;
    roomType: string;
    adults: number;
    childrenAges: number[];
    pricePerNight: number;
    subtotal: number;
  }[];
  holdExpiresAt: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  refund: {
    percentage: number;
    amount: number;
    status: "None" | "Pending" | "Refunded" | "Failed";
    refundId: string | null;
  } | null;
  canCancel: boolean;
  review: MyReview | null;
}

export interface CancellationPreview {
  totalPrice: number;
  currency: string | null;
  refundPercentage: number;
  refundAmount: number;
}

export interface BookableRoom {
  roomId: string;
  roomNumber: string;
  type: string;
  beds: number;
  maxOccupancy: number;
  pricePerNight: number;
  nights: number;
  totalStayPrice: number;
}

export interface HotelForBooking {
  name: string;
  address: string;
  currency: string;
  policy?: {
    checkInTime?: string;
    checkOutTime?: string;
    cancellationTiers?: { daysBeforeCheckIn: number; refundPercentage: number }[];
    updatedAt?: string;
  };
  availableRooms?: BookableRoom[];
  availableRoomsPagination?: { totalPages: number };
}

export interface MyReview {
  id: string;
  rating: number;
  comment: string | null;
  isHidden: boolean;
  moderatorReply: string | null;
}

export interface HotelReviewList {
  averageRating: number | null;
  ratingsCount: number;
  items: {
    id: string;
    rating: number;
    comment: string | null;
    reviewerName: string;
    moderatorReply: string | null;
    createdAt: string;
  }[];
  meta: { page: number; totalPages: number };
}

export interface HotelReservationList {
  items: {
    id: string;
    bookingReference: string | null;
    status: string;
    guest: { name: string; email: string };
    rooms: { roomId: string; roomNumber: string; adults: number; children: number }[];
    checkInDate: string;
    checkOutDate: string;
    totalPrice: number;
    currency: string | null;
  }[];
  meta: { page: number; totalPages: number };
}