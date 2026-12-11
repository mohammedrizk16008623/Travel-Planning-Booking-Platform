import type { ReactNode } from "react";

import { SiteShell } from "@/components/site/SiteShell";

/** The frame of the hotel and hotel-booking pages (SiteShell.tsx); Hotels and My stays are in the navbar */
export function HotelsShell({ children }: { children: ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
