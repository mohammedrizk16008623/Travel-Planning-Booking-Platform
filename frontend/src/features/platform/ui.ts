const focus = " focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-magenta";
export const ui = {
  page: "mx-auto w-full max-w-6xl px-4 py-8 text-navy sm:px-8 sm:py-12",
  card: "border-[1.5px] border-navy/20 bg-cream-light p-5 sm:p-7",
  input: "mt-1 w-full rounded-none border-[1.5px] border-navy/25 bg-white px-3 py-2.5 text-base text-ink focus:border-navy disabled:bg-cream" + focus,
  label: "block font-mono text-xs uppercase tracking-[0.14em] text-navy/80",
  button: "inline-flex min-h-11 items-center justify-center gap-2 border-[1.5px] border-navy bg-magenta px-5 py-2 font-display font-extrabold uppercase italic tracking-[0.06em] text-cream-light shadow-[4px_4px_0_var(--color-navy)] transition-[background-color,box-shadow,translate] hover:bg-magenta-deep active:translate-x-[2px] active:translate-y-[2px] active:shadow-[2px_2px_0_var(--color-navy)] disabled:cursor-wait disabled:opacity-60" + focus,
  secondary: "inline-flex min-h-11 items-center justify-center gap-2 border-[1.5px] border-navy bg-cream-light px-5 py-2 font-display font-bold uppercase italic tracking-[0.06em] text-navy hover:bg-cream disabled:opacity-60" + focus,
  danger: "inline-flex min-h-11 items-center justify-center gap-2 border-[1.5px] border-navy bg-navy px-5 py-2 font-display font-bold uppercase italic tracking-[0.06em] text-cream-light hover:bg-navy-soft disabled:opacity-60" + focus,
  muted: "text-sm leading-6 text-navy/70",
  title: "font-display text-3xl font-extrabold uppercase italic tracking-[-0.03em] text-navy sm:text-4xl",
  subtitle: "font-display text-xl font-bold italic tracking-[-0.02em] text-navy",
  error: "border-[1.5px] border-magenta bg-magenta/10 p-3 text-sm font-semibold text-magenta-deep",
  success: "border-[1.5px] border-navy/40 bg-cream p-3 text-sm text-navy",
  table: "w-full text-left text-sm text-navy",
  th: "border-b-[1.5px] border-navy px-4 py-3 text-[0.7rem] font-bold uppercase tracking-[0.12em] text-navy/60",
  td: "border-b border-navy/15 px-4 py-4 align-top",
};
