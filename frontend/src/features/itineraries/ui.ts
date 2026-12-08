/**
 * Class strings for the itinerary pages, in Contrail's look (cream paper,
 * navy ink, one magenta accent; see globals.css). Same role as
 * features/platform/ui.ts, so swapping the look is one file.
 */
const focus = " focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-magenta";

export const ui = {
  page: "mx-auto w-full max-w-6xl px-4 py-8 sm:px-8 sm:py-12",
  panel: "panel p-5 sm:p-6",
  card: "panel panel-lift block p-5",
  /** Big italic display heading */
  title: "font-display text-3xl font-extrabold italic tracking-[-0.035em] text-navy sm:text-4xl",
  subtitle: "font-display text-xl font-bold italic tracking-[-0.02em] text-navy",
  /** Small upright uppercase label with wide tracking */
  label: "block text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60",
  muted: "text-sm leading-6 text-navy/70",
  input:
    "mt-1 w-full border-[1.5px] border-navy/30 bg-cream-light px-3 py-2 font-display text-base font-semibold text-navy placeholder:font-normal placeholder:text-navy/35 focus:border-navy disabled:opacity-60" +
    focus,
  /** The primary action: one per view */
  primary: "btn-slant text-sm" + focus,
  /** A smaller action inside a panel: Contrail's cream face, navy rule and
   * hard magenta shadow, upright (magenta stays an accent, never a fill) */
  button:
    "inline-flex min-h-10 items-center justify-center gap-2 border-[1.5px] border-navy bg-cream px-4 py-2 font-display text-sm font-extrabold italic uppercase tracking-wide text-navy shadow-[0.22rem_0.22rem_0_var(--color-magenta)] transition hover:-translate-x-px hover:-translate-y-px hover:shadow-[0.3rem_0.3rem_0_var(--color-magenta)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[0.05rem_0.05rem_0_var(--color-magenta)] disabled:cursor-wait disabled:opacity-60" +
    focus,
  secondary:
    "inline-flex min-h-10 items-center justify-center gap-2 border-[1.5px] border-navy bg-cream-light px-4 py-2 font-display text-sm font-bold italic uppercase tracking-wide text-navy hover:bg-cream disabled:opacity-60" +
    focus,
  ghost: "btn-slant-ghost text-sm text-navy hover:text-magenta" + focus,
  danger:
    "inline-flex min-h-10 items-center justify-center gap-2 border-[1.5px] border-navy bg-navy px-4 py-2 font-display text-sm font-bold italic uppercase tracking-wide text-cream-light hover:bg-navy-soft disabled:opacity-60" +
    focus,
  /** A tiny text button (edit, delete, move) */
  link: "text-xs font-bold uppercase tracking-[0.12em] text-navy/70 underline-offset-4 hover:text-magenta hover:underline disabled:opacity-40" + focus,
  error: "border-[1.5px] border-magenta bg-magenta/10 p-3 text-sm font-semibold text-magenta-deep",
  success: "border-[1.5px] border-navy/40 bg-cream p-3 text-sm text-navy",
  /** A name chip: an airport, a country, a city */
  chip: "inline-flex items-center gap-1 border-[1.5px] border-navy bg-cream-light px-2 py-0.5 font-display text-xs font-semibold text-navy",
  badge: "inline-flex items-center px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-[0.14em]",
  table: "w-full text-left text-sm text-navy",
  th: "border-b-[1.5px] border-navy px-3 py-2 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-navy/60",
  td: "border-b border-navy/15 px-3 py-2 align-top",
};
