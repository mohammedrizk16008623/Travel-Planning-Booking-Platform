import type { ReactNode } from "react";
import { SectionMenu, SiteShell } from "@/components/site/SiteShell";
const LINKS = [{ href: "/flights", label: "Find flights" }, { href: "/flight-bookings", label: "My bookings" }, { href: "/account/airline", label: "Airline workspace" }] as const;
export default function FlightsLayout({ children }: { children: ReactNode }) { return <SiteShell menu={<SectionMenu label="Flights" links={LINKS} />}>{children}</SiteShell>; }
