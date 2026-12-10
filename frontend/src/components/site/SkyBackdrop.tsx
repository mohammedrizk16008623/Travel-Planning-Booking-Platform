import type { CSSProperties, ReactNode } from "react";
import DriftClouds from "@/components/home/DriftClouds";
import FeaturedSky from "@/components/home/FeaturedSky";
import "./SkyBackdrop.css";

// The home page's sky for the rest of the site: the hero's liquid blue running
// down into the yellow (FeaturedSky.tsx, with its wind) and the hero's
// drifting clouds (DriftClouds.tsx).
//
// - "full": the whole page is sky, with a sea of the hero's cloud banks along
//   the bottom for the content to float above (the sign-in pages).
// - "band": a strip of sky behind the top of the page (the navbar, the title,
//   the search) that fades into the cream paper the content sits on.
//
// The sky carries data-nav-sky, so the Navbar stays see-through over it and
// turns pink once it has scrolled away.

type Vars = CSSProperties & Record<`--${string}`, string | number>;

// The cloud sea: [sprite, flipped] in public/sprites/clouds, with each
// picture's width over height. The back row is the hero's big masses, hazed
// into the distance; the front row the long banks from under the hero's deck
const ASPECT: Record<string, number> = {
  "fg-bank-01": 7.51,
  "fg-bank-02": 5.37,
  "fg-mass-01": 2.03,
  "fg-mass-02": 2.25,
  "fg-mass-03": 2.26,
  "fg-mass-04": 2.31,
  "fg-tower-03": 1.59,
};
const BACK: [string, boolean][] = [
  ["fg-mass-01", false],
  ["fg-mass-03", true],
  ["fg-tower-03", false],
  ["fg-mass-02", false],
  ["fg-mass-04", true],
  ["fg-mass-03", false],
  ["fg-mass-02", true],
  ["fg-mass-04", false],
];
const FRONT: [string, boolean][] = [
  ["fg-bank-02", false],
  ["fg-bank-01", true],
  ["fg-bank-02", true],
  ["fg-bank-01", false],
];

function CloudRow({ sprites, row }: { sprites: [string, boolean][]; row: "back" | "front" }) {
  // Laid out twice and slid left by one copy, so the row never runs out
  const copy = (key: string) =>
    sprites.map(([sprite, flip], i) => (
      <span
        key={`${key}${i}`}
        className="sky-floor-cloud"
        style={{ "--aspect": ASPECT[sprite], backgroundImage: `url("/sprites/clouds/${sprite}.webp")`, scale: flip ? "-1 1" : undefined } as Vars}
      />
    ));
  return (
    <div className={`sky-floor-row sky-floor-${row}`}>
      <div className="sky-floor-track">
        {copy("a")}
        {copy("b")}
      </div>
    </div>
  );
}

export default function SkyBackdrop({ variant, children }: { variant: "full" | "band"; children: ReactNode }) {
  if (variant === "full") {
    return (
      <div data-nav-sky className="sky-full">
        <FeaturedSky />
        <DriftClouds
          lanes={[
            { layer: "far", top: "max(7rem, 17%)", delay: 60 },
            { layer: "mid", top: "max(9rem, 24%)", delay: 25 },
          ]}
        />
        <div aria-hidden className="sky-floor">
          <CloudRow sprites={BACK} row="back" />
          <CloudRow sprites={FRONT} row="front" />
        </div>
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
