import { Types } from 'mongoose';

import { BookingType } from './schemas/itinerary-booking.schema';

/** Minimal shape of a stored booking link (documents and lean objects). */
export interface BookingLinkSource {
  _id: Types.ObjectId;
  dayId: Types.ObjectId;
  type: BookingType;
  bookingId: Types.ObjectId;
  bookingReference: string | null;
  label: string;
  amount: number;
  currency: string;
}

/** ITN-27: a booking linked to an itinerary day, as returned to the owner. */
export function toBookingLinkView(link: BookingLinkSource) {
  return {
    id: link._id.toString(),
    dayId: link.dayId.toString(),
    type: link.type,
    bookingId: link.bookingId.toString(),
    bookingReference: link.bookingReference,
    label: link.label,
    amount: link.amount,
    currency: link.currency,
  };
}

export type BookingLinkView = ReturnType<typeof toBookingLinkView>;
