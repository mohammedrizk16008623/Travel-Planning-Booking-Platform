/**
 * The blog's visual building blocks, kept in one place.
 *
 * The team's shared style (GEN-14 to GEN-17) has not been published yet.
 * When it is, swap these classes (or the components using them) for the
 * shared ones; the pages themselves do not need to change.
 */
export const ui = {
  page: "mx-auto w-full max-w-4xl px-4 py-8 sm:px-6",
  pageNarrow: "mx-auto w-full max-w-2xl px-4 py-8 sm:px-6",
  h1: "text-2xl font-semibold tracking-tight sm:text-3xl",
  h2: "text-lg font-semibold",
  muted: "text-sm text-zinc-500 dark:text-zinc-400",
  card: "rounded-lg border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900",
  link: "text-blue-700 underline-offset-2 hover:underline dark:text-blue-400",
  button:
    "inline-flex items-center justify-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50",
  buttonSecondary:
    "inline-flex items-center justify-center gap-2 rounded-md border border-zinc-300 bg-white px-4 py-2 text-sm font-medium text-zinc-900 hover:bg-zinc-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800",
  buttonDanger:
    "inline-flex items-center justify-center gap-2 rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700 disabled:cursor-not-allowed disabled:opacity-50",
  buttonLink:
    "text-sm font-medium text-blue-700 hover:underline disabled:opacity-50 dark:text-blue-400",
  label: "mb-1 block text-sm font-medium",
  input:
    "w-full rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/20 aria-[invalid=true]:border-red-600 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100",
  fieldError: "mt-1 text-sm text-red-700 dark:text-red-400",
  alertError:
    "rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
  alertSuccess:
    "rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-200",
  tag: "inline-flex items-center rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-800 dark:text-zinc-200",
  badge:
    "inline-flex items-center rounded px-2 py-0.5 text-xs font-medium",
  skeleton: "animate-pulse rounded bg-zinc-200 dark:bg-zinc-800",
} as const;
