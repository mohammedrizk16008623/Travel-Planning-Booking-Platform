import Link from "next/link";

import { dateRange, plural } from "../format";
import type { ItinerarySummary } from "../types";
import { ui } from "../ui";

/** One itinerary in a list: its title, countries, dates, days and visibility */
export function ItineraryCard({
  itinerary,
  href,
  countryName,
  showVisibility = true,
}: {
  itinerary: ItinerarySummary;
  href: string;
  countryName: (code: string) => string;
  showVisibility?: boolean;
}) {
  return (
    <Link href={href} className={`${ui.card} flex h-full flex-col gap-3`}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-display text-lg font-bold italic leading-snug tracking-[-0.02em] text-navy">{itinerary.title}</h3>
        {showVisibility && <VisibilityBadge visibility={itinerary.visibility} hidden={itinerary.isHidden} />}
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {itinerary.countries.map((code) => (
          <li key={code} className={ui.chip}>
            <span className="italic">{code}</span> {countryName(code)}
          </li>
        ))}
      </ul>
      <p className="mt-auto text-sm text-navy/75">
        {dateRange(itinerary.startDate, itinerary.endDate)} · {plural(itinerary.dayCount, "day")}
      </p>
      {itinerary.clonedFrom && <p className="text-xs text-navy/60">Based on a trip by {itinerary.clonedFrom.authorName}</p>}
    </Link>
  );
}

export function VisibilityBadge({ visibility, hidden = false }: { visibility: "private" | "public"; hidden?: boolean }) {
  if (hidden) return <span className={`${ui.badge} border border-navy bg-navy text-cream-light`}>Hidden by admin</span>;
  return visibility === "public" ? (
    <span className={`${ui.badge} bg-magenta text-cream-light`}>Public</span>
  ) : (
    <span className={`${ui.badge} border border-navy/40 text-navy/70`}>Private</span>
  );
}
