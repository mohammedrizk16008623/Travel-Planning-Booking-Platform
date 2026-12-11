import type { ReactNode } from "react";

import { SiteShell } from "@/components/site/SiteShell";

/** My flights, my stays and my trips are in the navbar once signed in (Navbar.tsx) */
export default function FlightBookingsLayout({ children }: { children: ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
