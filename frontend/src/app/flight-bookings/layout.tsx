import type { ReactNode } from "react";

import { SectionMenu, SiteShell } from "@/components/site/SiteShell";

const LINKS = [
  { href: "/flight-bookings", label: "My flights" },
  { href: "/hotel-bookings", label: "My stays" },
  { href: "/itineraries", label: "My trips" },
] as const;

/**
 * The booking journey (/flight-bookings/new) marks its <main> with
 * data-no-section-menu: the navbar is enough there, so these links hide.
 * Done in CSS so the layout stays static (no usePathname, no Suspense).
 */
export default function FlightBookingsLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell
      menu={
        <div className="[body:has(main[data-no-section-menu])_&]:hidden">
          <SectionMenu label="Bookings" links={LINKS} />
        </div>
      }
    >
      {children}
    </SiteShell>
  );
}
