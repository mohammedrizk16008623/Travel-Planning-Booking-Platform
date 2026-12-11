"use client";

import { usePathname } from "next/navigation";

import { SectionMenu, type MenuLink } from "@/components/site/SiteShell";

/**
 * The bookings section's links up in the sky band. The 3D booking journey
 * (/flight-bookings/new) leaves them out: the navbar is enough there, and
 * the route and fares need the room.
 */
export function BookingsMenu({ links }: { links: readonly MenuLink[] }) {
  const path = usePathname();
  if (path === "/flight-bookings/new") return null;
  return <SectionMenu label="Bookings" links={links} />;
}
