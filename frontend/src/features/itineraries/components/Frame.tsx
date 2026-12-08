import Link from "next/link";
import type { ReactNode } from "react";

const LINKS = [
  ["/itineraries", "My trips"],
  ["/itineraries/explore", "Explore"],
  ["/itineraries/saved", "Saved"],
  ["/blog", "Stories"],
  ["/account", "Account"],
] as const;

/**
 * The itinerary pages' frame: a painted-sky band with the wordmark and the
 * section links (Contrail's top bar over the sky: cream lettering, small
 * upright uppercase labels), then the page on cream paper.
 */
export function ItineraryFrame({ children }: { children: ReactNode }) {
  return (
    <>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:block focus:bg-cream-light focus:p-3 focus:text-navy">
        Skip to content
      </a>
      <header className="sky-band text-cream">
        <nav aria-label="Itinerary navigation" className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-5 sm:px-8">
          <Link href="/" className="font-display text-2xl font-extrabold italic tracking-[-0.04em] lowercase">
            contrail
          </Link>
          <SteppedRule />
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {LINKS.map(([href, label]) => (
              <li key={href}>
                <Link href={href} className="text-xs font-bold uppercase tracking-[0.14em] hover:text-cream-light hover:underline hover:underline-offset-4">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </header>
      <div id="main-content" className="flex-1">
        {children}
      </div>
    </>
  );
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
