import type { ReactNode } from "react";

import { SectionMenu, SiteShell } from "@/components/site/SiteShell";

const LINKS = [
  { href: "/flight-bookings", label: "My flights" },
  { href: "/hotel-bookings", label: "My stays" },
  { href: "/itineraries", label: "My trips" },
] as const;

export default function FlightBookingsLayout({ children }: { children: ReactNode }) {
  return <SiteShell menu={<SectionMenu label="Bookings" links={LINKS} />}>{children}</SiteShell>;
}
