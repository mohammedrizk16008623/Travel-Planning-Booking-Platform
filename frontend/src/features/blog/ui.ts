/**
 * The blog's class strings, in the team's Contrail look (GEN-17): cream
 * paper, navy ink, one magenta accent, italic display type, flat panels with
 * hard offset shadows. Tokens and component classes are in globals.css; the
 * values follow features/itineraries/ui.ts (AGENTS.md, "Design").
 */
const focus =
  " focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-magenta";

export const ui = {
  page: "mx-auto w-full max-w-4xl px-4 py-8 text-navy sm:px-8 sm:py-12",
  pageNarrow: "mx-auto w-full max-w-3xl px-4 py-8 text-navy sm:px-8 sm:py-12",
  /** Big italic display heading */
  // Page titles sit up in the sky band (BlogShell.tsx): cream poster type with
  // a hard navy shadow, as on the sign-in page
  h1: "font-display text-3xl font-extrabold uppercase italic leading-[0.95] tracking-[-0.035em] text-cream-light [text-shadow:0.045em_0.05em_0_var(--color-navy)] sm:text-5xl",
  /** Section and card headings */
  h2: "font-display text-xl font-bold italic tracking-[-0.02em] text-navy",
  muted: "text-sm leading-6 text-navy/70",
  /** A flat poster panel */
  card: "panel p-5",
  link:
    "font-semibold text-navy underline decoration-magenta decoration-2 underline-offset-4 hover:text-magenta-deep" +
    focus,
  /** The main action in a panel: cream face, navy rule, hard magenta shadow */
  button:
    "inline-flex min-h-10 items-center justify-center gap-2 border-[1.5px] border-navy bg-cream px-4 py-2 font-display text-sm font-extrabold italic uppercase tracking-wide text-navy shadow-[0.22rem_0.22rem_0_var(--color-magenta)] transition hover:-translate-x-px hover:-translate-y-px hover:shadow-[0.3rem_0.3rem_0_var(--color-magenta)] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[0.05rem_0.05rem_0_var(--color-magenta)] disabled:cursor-not-allowed disabled:opacity-60" +
    focus,
  buttonSecondary:
    "inline-flex min-h-10 items-center justify-center gap-2 border-[1.5px] border-navy bg-cream-light px-4 py-2 font-display text-sm font-bold italic uppercase tracking-wide text-navy hover:bg-cream disabled:cursor-not-allowed disabled:opacity-60" +
    focus,
  /** Destructive: navy fill (magenta is never a fill) */
  buttonDanger:
    "inline-flex min-h-10 items-center justify-center gap-2 border-[1.5px] border-navy bg-navy px-4 py-2 font-display text-sm font-bold italic uppercase tracking-wide text-cream-light hover:bg-navy-soft disabled:cursor-not-allowed disabled:opacity-60" +
    focus,
  /** A tiny text button (edit, delete, report) */
  buttonLink:
    "text-xs font-bold uppercase tracking-[0.12em] text-navy/70 underline-offset-4 hover:text-magenta-deep hover:underline disabled:opacity-40" +
    focus,
  /** Small upright uppercase label with wide tracking */
  label: "mb-1 block text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60",
  input:
    "w-full border-[1.5px] border-navy/30 bg-cream-light px-3 py-2 font-display text-base font-semibold text-navy placeholder:font-normal placeholder:text-navy/35 focus:border-navy aria-[invalid=true]:border-magenta disabled:opacity-60" +
    focus,
  /** Long text (post body, comments): the reading font */
  textarea:
    "w-full border-[1.5px] border-navy/30 bg-cream-light px-3 py-2 font-body text-base leading-7 text-navy placeholder:text-navy/35 focus:border-navy aria-[invalid=true]:border-magenta disabled:opacity-60" +
    focus,
  fieldError: "mt-1 text-sm font-semibold text-magenta-deep",
  alertError:
    "border-[1.5px] border-magenta bg-magenta/10 p-3 text-sm font-semibold text-magenta-deep",
  alertSuccess: "border-[1.5px] border-navy/40 bg-cream p-3 text-sm text-navy",
  /** A tag chip */
  tag:
    "inline-flex items-center border-[1.5px] border-navy bg-cream-light px-2 py-0.5 font-display text-xs font-semibold text-navy hover:border-magenta hover:text-magenta-deep" +
    focus,
  badge:
    "inline-flex items-center px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-[0.14em]",
  badgeDraft: "border-[1.5px] border-navy/40 text-navy/70",
  badgePublished: "bg-navy text-cream-light",
  badgeHidden: "border-[1.5px] border-magenta text-magenta-deep",
  skeleton: "animate-pulse bg-navy/10",
  /** The native <dialog> used for confirmations and reports */
  dialog:
    "m-auto w-[min(28rem,calc(100%-2rem))] border-[1.5px] border-navy bg-cream-light p-0 text-navy shadow-[0.45rem_0.45rem_0_rgb(35_42_77/0.2)] backdrop:bg-navy/40",
  /** A thin ink rule between sections */
  rule: "border-navy/20",
} as const;
