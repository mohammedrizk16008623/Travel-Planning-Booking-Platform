import type { ReactNode } from "react";

import { SiteShell } from "@/components/site/SiteShell";
import { BookingsMenu } from "@/features/flight-bookings/components/BookingsMenu";

const LINKS = [
  { href: "/flight-bookings", label: "My flights" },
  { href: "/hotel-bookings", label: "My stays" },
  { href: "/itineraries", label: "My trips" },
] as const;

export default function FlightBookingsLayout({ children }: { children: ReactNode }) {
  return <SiteShell menu={<BookingsMenu links={LINKS} />}>{children}</SiteShell>;
}
