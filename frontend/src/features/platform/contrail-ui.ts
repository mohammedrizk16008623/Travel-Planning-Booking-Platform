
/**
 * GEN-17 — Contrail UI classes for gradual migration.
 *
 * Mirrors the visual conventions in
 * features/itineraries/ui.ts without coupling
 * the shared platform layer to an itinerary feature.
 *
 * The existing platform/ui.ts export remains unchanged.
 */

const focus =
  " focus-visible:outline-2" +
  " focus-visible:outline-offset-3" +
  " focus-visible:outline-magenta";

export const contrailUi = {
  page:
    "mx-auto w-full max-w-6xl px-4 py-8 " +
    "text-navy sm:px-8 sm:py-12",

  card: "panel p-5 sm:p-7",

  input:
    "mt-1 w-full min-h-11 border-[1.5px] " +
    "border-navy/30 bg-cream-light px-3 py-2.5 " +
    "font-body text-base text-navy " +
    "placeholder:text-navy/40 disabled:opacity-60" +
    focus,

  label:
    "block text-sm font-bold text-navy",

  button:
    "inline-flex min-h-11 items-center justify-center " +
    "gap-2 border-[1.5px] border-navy bg-cream " +
    "px-4 py-2 font-display text-sm font-extrabold " +
    "italic uppercase tracking-wide text-navy " +
    "shadow-[0.22rem_0.22rem_0_var(--color-magenta)] " +
    "hover:-translate-x-px hover:-translate-y-px " +
    "disabled:cursor-wait disabled:opacity-60" +
    focus,

  secondary:
    "inline-flex min-h-11 items-center justify-center " +
    "gap-2 border-[1.5px] border-navy bg-cream-light " +
    "px-4 py-2 font-display text-sm font-bold italic " +
    "uppercase tracking-wide text-navy " +
    "hover:bg-cream disabled:opacity-60" +
    focus,

  danger:
    "inline-flex min-h-11 items-center justify-center " +
    "gap-2 border-[1.5px] border-navy bg-navy " +
    "px-4 py-2 font-display text-sm font-bold " +
    "italic uppercase tracking-wide text-cream-light " +
    "hover:bg-navy-soft disabled:opacity-60" +
    focus,

  muted:
    "text-sm leading-6 text-navy/70",

  title:
    "font-display text-3xl font-extrabold italic " +
    "tracking-[-0.035em] text-navy sm:text-4xl",

  subtitle:
    "font-display text-xl font-bold italic " +
    "tracking-[-0.02em] text-navy",

  error:
    "border-[1.5px] border-magenta bg-magenta/10 " +
    "p-3 text-sm font-semibold text-magenta-deep",

  success:
    "border-[1.5px] border-navy/40 bg-cream " +
    "p-3 text-sm text-navy",

  table: "w-full text-left text-sm text-navy",

  th:
    "border-b-[1.5px] border-navy px-4 py-3 " +
    "font-bold text-navy/70",

  td:
    "border-b border-navy/15 px-4 py-4 align-top",
} as const;
