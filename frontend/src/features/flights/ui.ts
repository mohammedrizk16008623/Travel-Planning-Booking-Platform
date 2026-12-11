/**
 * Class strings for the flight search and the airline's flight pages, in the
 * same flat poster look as the flight-booking pages (features/flight-bookings).
 */
const focus = " focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-magenta";

export const flightUi = {
  page: "mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12",
  eyebrow: "text-[0.68rem] font-bold uppercase tracking-[0.18em] text-magenta-deep",
  title: "font-display text-3xl font-extrabold italic tracking-[-0.04em] text-navy sm:text-5xl",
  subtitle: "font-display text-xl font-extrabold italic tracking-[-0.025em] text-navy sm:text-2xl",
  label: "block text-[0.68rem] font-bold uppercase tracking-[0.14em] text-navy/60",
  /** A field: only a ruled line under it, so a form reads as one sheet, not a grid of boxes */
  input:
    "mt-1 block min-h-10 w-full border-0 border-b-[1.5px] border-navy/25 bg-transparent px-0 py-1.5 font-body text-base font-semibold normal-case tracking-normal text-navy outline-none transition-colors placeholder:font-normal placeholder:text-navy/35 hover:border-navy/50 focus:border-navy disabled:opacity-55" +
    focus,
  /** A file picker on the same ruled line, its button a small cream tab */
  file:
    "mt-1.5 block w-full border-0 border-b-[1.5px] border-navy/25 pb-2 font-body text-sm normal-case tracking-normal text-navy/70 file:mr-3 file:cursor-pointer file:border-[1.5px] file:border-navy file:bg-cream file:px-3 file:py-1.5 file:font-display file:text-xs file:font-extrabold file:italic file:uppercase file:tracking-wide file:text-navy hover:file:bg-cream-light" +
    focus,
  /** The route on the search ticket: the same ruled line, in the display face */
  route:
    "mt-1 block min-h-11 w-full border-0 border-b-[1.5px] border-navy/25 bg-transparent px-0 py-1.5 font-display text-lg font-extrabold italic normal-case tracking-[-0.01em] text-navy outline-none transition-colors hover:border-navy/50 focus:border-navy" +
    focus,
  card: "panel space-y-4 p-5 sm:p-6",
  /** A form on one paper sheet with a hard navy shadow */
  sheet: "dossier-sheet space-y-6 p-5 sm:p-7",
  /** The row that holds a form's button, under a perforation */
  actions: "flex flex-wrap items-center gap-x-5 gap-y-3 border-t-[1.5px] border-dashed border-navy/30 pt-5",
  /** Notes: a rule down the left instead of a box all round */
  error: "border-l-[3px] border-magenta bg-cream-light px-4 py-3 text-sm font-semibold text-magenta-deep",
  success: "border-l-[3px] border-navy bg-cream-light px-4 py-3 text-sm font-semibold text-navy",
  muted: "text-sm leading-6 text-navy/70",
} as const;
