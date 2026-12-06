import Link from "next/link";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { ui } from "@/features/platform/ui";
import type { Pagination } from "./types";

export function LoadError({ error, href }: { error: unknown; href: string }) {
  const expired = error instanceof ApiError && error.status === 401;
  return <div role="alert" className={ui.error}>
    <p>{errorMessage(error)}</p>
    <Link className={`${ui.secondary} mt-3`} href={expired ? `/session/refresh?next=${encodeURIComponent(href)}` : href} prefetch={false}>
      {expired ? "Restore session" : "Try again"}
    </Link>
  </div>;
}

export function ListPagination({ pagination, href, query }: { pagination: Pagination; href: string; query: string }) {
  const pageLink = (page: number) => {
    const params = new URLSearchParams(query);
    params.set("page", String(page));
    return `${href}?${params}`;
  };
  return <nav aria-label="Results pages" className="mt-5 flex flex-wrap items-center justify-between gap-3">
    <p className={ui.muted}>{pagination.total} {pagination.total === 1 ? "result" : "results"}{pagination.totalPages > 0 ? ` · Page ${pagination.page} of ${pagination.totalPages}` : ""}</p>
    <div className="flex gap-2">
      {pagination.page > 1 && <Link className={ui.secondary} href={pageLink(pagination.page - 1)} prefetch={false}>Previous</Link>}
      {pagination.page < pagination.totalPages && <Link className={ui.secondary} href={pageLink(pagination.page + 1)} prefetch={false}>Next</Link>}
    </div>
  </nav>;
}

export function EmptyList({ message, href }: { message: string; href: string }) {
  return <div className={`${ui.card} py-10 text-center`}>
    <p className={ui.subtitle}>{message}</p>
    <p className={`${ui.muted} my-3`}>Try a different search or clear the filters.</p>
    <Link href={href} className={ui.secondary} prefetch={false}>Clear filters</Link>
  </div>;
}

export function LoadingList() {
  return <p className={`${ui.card} animate-pulse`} role="status">Loading administration tools…</p>;
}
