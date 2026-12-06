const focus = " focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-700";
export const ui = {
  page: "mx-auto w-full max-w-6xl px-4 py-8 text-slate-900 sm:px-8 sm:py-12",
  card: "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7",
  input: "mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 disabled:bg-slate-100" + focus,
  label: "block text-sm font-semibold text-slate-700",
  button: "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-sky-800 px-4 py-2 font-semibold text-white hover:bg-sky-900 disabled:cursor-wait disabled:opacity-60" + focus,
  secondary: "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60" + focus,
  danger: "inline-flex min-h-11 items-center justify-center rounded-lg bg-red-700 px-4 py-2 font-semibold text-white hover:bg-red-800 disabled:opacity-60" + focus,
  muted: "text-sm leading-6 text-slate-600",
  title: "text-3xl font-semibold tracking-tight text-slate-950 sm:text-4xl",
  subtitle: "text-xl font-semibold text-slate-900",
  error: "rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800",
  success: "rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900",
  table: "w-full text-left text-sm",
  th: "border-b border-slate-200 bg-slate-50 px-4 py-3 font-semibold text-slate-600",
  td: "border-b border-slate-100 px-4 py-4 align-top",
};
