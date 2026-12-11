import type { ReactNode } from "react";
import { SiteShell } from "@/components/site/SiteShell";
/** Flights, my flights and the airline workspace are in the navbar (Navbar.tsx) */
export default function FlightsLayout({ children }: { children: ReactNode }) { return <SiteShell>{children}</SiteShell>; }
