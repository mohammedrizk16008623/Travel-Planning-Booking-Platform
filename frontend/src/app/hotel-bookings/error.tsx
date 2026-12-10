"use client"; // Error boundaries must be Client Components

import { HotelError } from "@/features/hotel-bookings/HotelError";

/** A hotel booking page failed to load; the layout already provides the frame. */
export default function HotelBookingsErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return <HotelError retry={retry} backHref="/hotel-bookings" backLabel="Back to my reservations" />;
}