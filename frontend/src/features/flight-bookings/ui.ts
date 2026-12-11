/**
 * Class strings for the flight-booking and airline pages, in Contrail's look.
 * Built on the itinerary pages' ui.ts (the reference), plus the few pieces
 * these pages add: tabs, a step bar, a note, the hold timer and a stat.
 */
import { ui as base } from "@/features/itineraries/ui";

const focus = " focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-magenta";

export const ui = {
  ...base,
  /** A narrower page for forms and the boarding pass */
  narrow: "mx-auto w-full max-w-4xl px-4 py-8 sm:px-8 sm:py-12",
  kicker: "mb-2 text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60",
  /** The selected tab or filter */
  active:
    "inline-flex min-h-10 items-center justify-center gap-2 border-[1.5px] border-navy bg-navy px-4 py-2 font-display text-sm font-bold italic uppercase tracking-wide text-cream-light" +
    focus,
  note: "border-l-[3px] border-navy bg-cream px-3 py-2 text-sm text-navy",
  /** A number that matters: a total, seats left */
  stat: "font-display text-2xl font-extrabold italic tracking-[-0.03em] text-navy",
  /** A checkbox in Contrail ink */
  check: "mt-0.5 size-5 shrink-0 accent-navy" + focus,
  select:
    "mt-1 w-full border-[1.5px] border-navy/30 bg-cream-light px-3 py-2 font-display text-base font-semibold text-navy focus:border-navy disabled:opacity-60" +
    focus,
  /** A row of definition pairs */
  facts: "grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3",
};

/** The badge colours of each booking status: one magenta accent, for the state that needs action. */
export function statusTone(status: string): string {
  if (status === "Pending Payment") return "border-[1.5px] border-magenta text-magenta-deep";
  if (status === "Confirmed" || status === "Scheduled") return "bg-navy text-cream-light";
  if (status === "Cancelled" || status === "Expired") return "border-[1.5px] border-navy/40 text-navy/60 line-through decoration-1";
  return "border-[1.5px] border-navy text-navy";
}
