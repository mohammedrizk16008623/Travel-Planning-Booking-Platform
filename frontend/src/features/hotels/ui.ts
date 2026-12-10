/**
 * Class strings for the hotel pages in Contrail's look (cream paper, navy
 * ink, one magenta accent; tokens and .panel/.btn-slant in globals.css).
 * Modelled on features/itineraries/ui.ts, the reference implementation.
 */
const focus = " focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-magenta";

export const ui = {
  page: "mx-auto w-full max-w-6xl px-4 py-8 text-navy sm:px-8 sm:py-12",
  /** A flat cream panel with a navy rule and a hard offset shadow */
  card: "panel p-5 sm:p-6",
  /** A panel that lifts with a magenta shadow on hover (search results) */
  lift: "panel panel-lift p-5 sm:p-6",
  /** Small upright uppercase label above a page title */
  kicker: "mb-2 text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60",
  title: "font-display text-3xl font-extrabold italic tracking-[-0.035em] text-navy sm:text-4xl",
  subtitle: "font-display text-xl font-bold italic tracking-[-0.02em] text-navy",
  /** Small upright uppercase label with wide tracking (form fields) */
  label: "block text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60",
  muted: "text-sm leading-6 text-navy/70",
  input:
    "mt-1 w-full min-h-11 border-[1.5px] border-navy/30 bg-cream-light px-3 py-2 font-display text-base font-semibold normal-case tracking-normal text-navy placeholder:font-normal placeholder:text-navy/35 focus:border-navy disabled:opacity-60" +
    focus,
  /** The primary action, one per view; put the label in a <span> */
  primary: "btn-slant text-sm" + focus,
  /** A smaller action inside a panel: cream face, navy rule, hard magenta shadow */
  button:
    "inline-flex min-h-11 items-center justify-center gap-2 border-[1.5px] border-navy bg-cream px-4 py-2 font-display text-sm font-extrabold italic uppercase tracking-wide text-navy shadow-[0.22rem_0.22rem_0_var(--color-magenta)] transition hover:-translate-x-px hover:-translate-y-px hover:shadow-[0.3rem_0.3rem_0_var(--color-magenta)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[0.05rem_0.05rem_0_var(--color-magenta)] disabled:cursor-not-allowed disabled:opacity-50" +
    focus,
  secondary:
    "inline-flex min-h-11 items-center justify-center gap-2 border-[1.5px] border-navy bg-cream-light px-4 py-2 font-display text-sm font-bold italic uppercase tracking-wide text-navy hover:bg-cream disabled:opacity-60" +
    focus,
  /** The selected tab or filter */
  active:
    "inline-flex min-h-11 items-center justify-center gap-2 border-[1.5px] border-navy bg-navy px-4 py-2 font-display text-sm font-bold italic uppercase tracking-wide text-cream-light" +
    focus,
  ghost: "btn-slant-ghost text-sm text-navy hover:text-magenta" + focus,
  danger:
    "inline-flex min-h-11 items-center justify-center gap-2 border-[1.5px] border-navy bg-navy px-4 py-2 font-display text-sm font-bold italic uppercase tracking-wide text-cream-light hover:bg-navy-soft disabled:opacity-60" +
    focus,
  /** A tiny text action or inline link */
  link: "font-bold text-navy underline decoration-magenta decoration-2 underline-offset-4 hover:text-magenta" + focus,
  error: "border-[1.5px] border-magenta bg-magenta/10 p-3 text-sm font-semibold text-magenta-deep",
  success: "border-[1.5px] border-navy/40 bg-cream p-3 text-sm text-navy",
  /** A heads-up that is not an error */
  note: "border-l-[3px] border-navy bg-cream px-3 py-2 text-sm text-navy",
  chip: "inline-flex items-center gap-1 border-[1.5px] border-navy bg-cream-light px-2 py-0.5 font-display text-xs font-semibold text-navy",
  badge: "inline-flex items-center border-[1.5px] px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-[0.14em]",
  table: "w-full text-left text-sm text-navy",
  th: "border-b-[1.5px] border-navy px-3 py-2 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-navy/60",
  td: "border-b border-navy/15 px-3 py-3 align-top",
  /** An empty photo slot or placeholder */
  placeholder: "flex items-center justify-center border-[1.5px] border-dashed border-navy/40 bg-cream text-sm text-navy/60",
};
