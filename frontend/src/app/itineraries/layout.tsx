import type { ReactNode } from "react";

import { ItineraryFrame } from "@/features/itineraries/components/Frame";

/** The fonts come from the root layout; the frame is the site's (SiteShell.tsx) */
export default function ItinerariesLayout({ children }: { children: ReactNode }) {
  return <ItineraryFrame>{children}</ItineraryFrame>;
}
