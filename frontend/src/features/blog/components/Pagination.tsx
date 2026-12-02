import Link from "next/link";

import { ui } from "../ui";

/**
 * Previous / next links for a 10-per-page list (GEN-05). Keeps the other
 * query parameters (search, sort, ...).
 */
export function Pagination({
  basePath,
  params = {},
  page,
  totalPages,
  pageParam = "page",
}: {
  basePath: string;
  params?: Record<string, string | undefined>;
  page: number;
  totalPages: number;
  pageParam?: string;
}) {
  if (totalPages <= 1) return null;

  const href = (target: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value) search.set(key, value);
    }
    if (target > 1) search.set(pageParam, String(target));
    const text = search.toString();
    return text ? `${basePath}?${text}` : basePath;
  };

  return (
    <nav
      aria-label="Pagination"
      className="mt-6 flex items-center justify-between gap-4"
    >
      {page > 1 ? (
        <Link href={href(page - 1)} className={ui.buttonSecondary}>
          ← Previous
        </Link>
      ) : (
        <span />
      )}
      <span className={ui.muted}>
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link href={href(page + 1)} className={ui.buttonSecondary}>
          Next →
        </Link>
      ) : (
        <span />
      )}
    </nav>
  );
}
