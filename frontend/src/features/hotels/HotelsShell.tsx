import type { ReactNode } from "react";

import { SectionMenu, SiteShell } from "@/components/site/SiteShell";

const LINKS = [
  { href: "/hotels", label: "Find a stay" },
  { href: "/hotel-bookings", label: "My stays" },
] as const;

/** The frame of the hotel and hotel-booking pages (SiteShell.tsx) */
export function HotelsShell({ children }: { children: ReactNode }) {
  return <SiteShell menu={<SectionMenu label="Hotels" links={LINKS} />}>{children}</SiteShell>;
}
