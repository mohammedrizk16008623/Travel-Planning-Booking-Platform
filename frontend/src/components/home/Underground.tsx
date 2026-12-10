// Under the runway: the home page carries on down through the earth, in cross
// section, with things buried in it (a passport, a camera, a ticket) and the
// page's foot in a cream pocket among them. Its top is the earth along the
// bottom of the runway (StoryCanvas.tsx), so the two meet as the stage
// scrolls away.
//
// Wide windows get the painted cross-section (public/art/underground.webp, made
// by tools/ground.py) with the footer set in its pocket; narrower ones, where
// the pocket would be too short for it, get the layers drawn in CSS. The
// footer itself is HTML either way.
import Link from "next/link";

const LINKS = [
  { href: "/#plan", label: "Plan a trip" },
  { href: "/flights", label: "Flights" },
  { href: "/hotels", label: "Hotels" },
  { href: "/login", label: "Sign in" },
];

// Wavy edges between the layers (an SVG path across 0..100 wide, 0..10 high)
const WAVE =
  "M0 6 C 12 2, 22 9, 36 5 S 60 2, 74 6 S 92 9, 100 4 L100 10 L0 10 Z";

function Layer({ className }: { className: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 100 10"
      preserveAspectRatio="none"
      className={`absolute inset-x-0 block h-16 w-full ${className}`}
    >
      <path d={WAVE} fill="currentColor" />
    </svg>
  );
}

// The footer's own words and links, in the painted pocket (wide) or in a
// cream card (narrow)
function Foot({ wide }: { wide: boolean }) {
  return (
    <>
      <div className="flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p
            className={`font-display font-extrabold italic leading-[0.85] tracking-[-0.045em] ${
              wide
                ? "text-[clamp(3rem,5.6vw,6.2rem)]"
                : "text-[clamp(3rem,9vw,6.2rem)]"
            }`}
          >
            contrail
          </p>
          <span
            aria-hidden
            className="mt-4 block h-1.5 w-28 -skew-x-[20deg] bg-magenta"
          />
          <p className="mt-4 max-w-sm text-sm font-medium text-navy/75">
            Flights and places to stay, planned on one map. Go further.
          </p>
        </div>
        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-7 gap-y-3 font-display text-[0.72rem] font-bold uppercase tracking-[0.14em]">
            {LINKS.map((l) => (
              <li key={l.href}>
                <Link
                  href={l.href}
                  className="transition-colors hover:text-magenta-deep"
                >
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <p
        className={`border-t-[1.5px] border-navy pt-4 text-xs font-medium text-navy/65 ${wide ? "mt-[2.2vw]" : "mt-8"}`}
      >
        A student project for Software Project I, Winter 2026.
      </p>
    </>
  );
}

export default function Underground() {
  return (
    <footer className="relative overflow-hidden bg-earth text-navy">
      {/* Wide: the painted earth; its pocket is 9-88% across and 35-83% down
          through its middle, so the footer sits inside that, clear of its
          rounded ends */}
      <div className="relative hidden aspect-[1672/941] w-full bg-[url(/art/underground.webp)] bg-[length:100%_100%] lg:block">
        <div className="absolute inset-x-[16%] bottom-[20%] top-[39%] flex flex-col justify-center">
          <Foot wide />
        </div>
      </div>

      {/* Narrow: the layers in CSS (the painted things are too small to
          read at this width) */}
      <div className="lg:hidden">
        <div className="relative h-[34vh] bg-earth">
          <Layer className="bottom-0 text-earth-mid" />
        </div>
        <div className="relative bg-earth-mid pb-6">
          <Layer className="-bottom-0 text-earth-deep" />

          {/* The pocket */}
          <div className="relative mx-auto max-w-5xl px-6 pb-16 pt-6 sm:px-10">
            <div className="rounded-[2.5rem_3rem_2.8rem_2.2rem] bg-cream px-8 py-10 shadow-[inset_0_6px_0_rgb(35_42_77/0.08)] sm:px-12 sm:py-12">
              <Foot wide={false} />
            </div>
          </div>
        </div>
        <div className="h-24 bg-earth-deep" />
      </div>
    </footer>
  );
}
