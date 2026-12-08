import Link from "next/link";

import { ui } from "../ui";

/** Previous / next links that keep the page's other search parameters */
export function Pagination({
  path,
  params,
  page,
  totalPages,
}: {
  path: string;
  params: Record<string, string>;
  page: number;
  totalPages: number;
}) {
  if (totalPages <= 1) return null;
  const href = (to: number) => `${path}?${new URLSearchParams({ ...params, page: String(to) })}`;
  return (
    <nav aria-label="Pages" className="mt-8 flex items-center justify-center gap-6">
      {page > 1 ? (
        <Link href={href(page - 1)} className={ui.ghost}>
          ← Previous
        </Link>
      ) : (
        <span />
      )}
      <span className={ui.label}>
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={href(page + 1)} className={ui.ghost}>
          Next →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** A page number from the URL, at least 1 */
export function pageFrom(value: string | string[] | undefined): number {
  const page = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

/** One value of a search parameter */
export function param(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}
