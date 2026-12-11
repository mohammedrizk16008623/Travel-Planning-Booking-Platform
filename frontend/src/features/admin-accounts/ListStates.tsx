import Link from "next/link";
import { ApiError, errorMessage } from "@/features/platform/errors";
import type { Pagination } from "./types";
import { ui } from "./ui";
import { PageLoading } from "@/components/site/PageLoading";

export function LoadError({ error, href }: { error: unknown; href: string }) {
  const expired = error instanceof ApiError && error.status === 401;

  return (
    <div role="alert" className={ui.error}>
      <p>{errorMessage(error)}</p>
      <Link
        className={`${ui.secondary} mt-3`}
        href={expired ? `/session/refresh?next=${encodeURIComponent(href)}` : href}
        prefetch={false}
      >
        {expired ? "Restore session" : "Try again"}
      </Link>
    </div>
  );
}

export function ListPagination({
  pagination,
  href,
  query,
}: {
  pagination: Pagination;
  href: string;
  query: string;
}) {
  const { page, total, totalPages } = pagination;

  function pageLink(target: number) {
    const params = new URLSearchParams(query);
    params.set("page", String(target));
    return `${href}?${params}`;
  }

  return (
    <nav aria-label="Results pages" className="mt-5 flex flex-wrap items-center justify-between gap-3">
      <p className={ui.muted}>
        {total} {total === 1 ? "result" : "results"}
        {totalPages > 0 && ` · Page ${page} of ${totalPages}`}
      </p>
      <div className="flex flex-wrap gap-2">
        {page > 1 && (
          <Link className={ui.secondary} href={pageLink(page - 1)} prefetch={false}>
            Previous
          </Link>
        )}
        {page < totalPages && (
          <Link className={ui.secondary} href={pageLink(page + 1)} prefetch={false}>
            Next
          </Link>
        )}
      </div>
    </nav>
  );
}

export function EmptyList({ message, href }: { message: string; href: string }) {
  return (
    <div className={`${ui.card} py-10 text-center`}>
      <p className={ui.subtitle}>{message}</p>
      <Link href={href} className={`${ui.secondary} mt-3`} prefetch={false}>
        Clear filters
      </Link>
    </div>
  );
}

export function LoadingList() {
  return <PageLoading label="Loading administration tools" />;
}