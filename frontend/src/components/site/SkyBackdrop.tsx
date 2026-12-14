import type { ReactNode } from "react";
import DriftClouds from "@/components/home/DriftClouds";
import FeaturedSky from "@/components/home/FeaturedSky";
import "./SkyBackdrop.css";

// The home page's sky for the rest of the site: the hero's liquid blue running
// down into the yellow (FeaturedSky.tsx, with its wind) and the hero's
// drifting clouds (DriftClouds.tsx).
//
// - "full": the whole page is sky, with the hero's deck of clouds along the
//   bottom for the content to float above (the sign-in pages).
// - "band": a strip of sky behind the top of the page (the navbar, the title,
//   the search) that fades into the cream paper the content sits on.
//
// The sky carries data-nav-sky, so the Navbar stays see-through over it and
// turns pink once it has scrolled away.

/**
 * The hero's dense deck of clouds (sprites/horizon/cloud-deck.webp: the rows of
 * its horizon band in its own colours, baked into one strip that repeats
 * sideways), drifting along the bottom of whatever holds it.
 */
export function CloudDeck({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`cloud-deck ${className}`}><div className="cloud-deck-track" /></div>;
}

export default function SkyBackdrop({ variant, children }: { variant: "full" | "band"; children: ReactNode }) {
  if (variant === "full") {
    return (
      <div data-nav-sky className="sky-full">
        <FeaturedSky />
        <DriftClouds
          lanes={[
            { layer: "far", top: "max(4.75rem, 10%)", delay: 60 },
            { layer: "mid", top: "max(5.5rem, 13%)", delay: 25 },
          ]}
        />
        <CloudDeck />
        {children}
      </div>
    );
  }
  return (
    <div className="sky-page-band">
      <div data-nav-sky aria-hidden className="sky-page-band-sky">
        <FeaturedSky />
        <DriftClouds lanes={[{ layer: "far", top: "max(5.5rem, 22%)", delay: 90 }]} />
      </div>
      {children}
    </div>
  );
}
