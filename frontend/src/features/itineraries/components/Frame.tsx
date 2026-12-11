import type { ReactNode } from "react";

import { SectionMenu, SiteShell } from "@/components/site/SiteShell";

// My trips itself is in the navbar ("My trips" signed in, "Trips" for guests: Navbar.tsx)
const LINKS = [
  { href: "/itineraries/explore", label: "Explore" },
  { href: "/itineraries/saved", label: "Saved" },
] as const;

/**
 * The itinerary pages' frame: the site's navbar over a band of sky with the
 * section's links (SiteShell.tsx), then the page on cream paper.
 */
export function ItineraryFrame({ children }: { children: ReactNode }) {
  return <SiteShell menu={<SectionMenu label="Trips" links={LINKS} />}>{children}</SiteShell>;
}

/** A thin rule that steps up once (Contrail's navbar and section marks) */
export function SteppedRule({ className = "hidden h-3 w-24 sm:block" }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 12" preserveAspectRatio="none" className={className}>
      <path d="M0 10 H55 L62 2 H100" fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Contrail's section mark: an italic magenta number and a stepped rule */
export function SectionMark({ number, children }: { number: string; children: ReactNode }) {
  return (
    <div className="mb-4 flex items-center gap-3">
      <span className="font-display text-lg font-extrabold italic text-magenta">{number}</span>
      <SteppedRule className="h-3 w-14 text-magenta" />
      <h2 className="font-display text-xl font-bold italic tracking-[-0.02em] text-navy">{children}</h2>
    </div>
  );
}
