"use client"; // Error boundaries must be Client Components

import { HotelError } from "@/features/hotel-bookings/HotelError";
import { PlatformFrame } from "@/features/platform/components";

/** A hotel reservations or reviews page failed to load; adds the frame itself. */
export default function HotelsErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <PlatformFrame>
      <HotelError retry={retry} backHref="/account/hotel" backLabel="Back to your hotel account" />
    </PlatformFrame>
  );
}