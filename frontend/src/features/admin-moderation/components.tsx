import Link from "next/link";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { queryString } from "./format";
import type { PaginationInfo } from "./types";
import { ui } from "./ui";
import { PageLoading } from "@/components/site/PageLoading";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <PageLoading label={label} />;
}

export function LoadProblem({ error, returnTo }: { error: unknown; returnTo: string }) {
  const expired = error instanceof ApiError && error.status === 401;
  const href = expired ? `/session/refresh?next=${encodeURIComponent(returnTo)}` : returnTo;

  return (
    <div role="alert" className={ui.error}>
      <p>{errorMessage(error)}</p>
      <Link className={`${ui.secondary} mt-3`} href={href} prefetch={false}>
        {expired ? "Restore session" : "Try again"}
      </Link>
    </div>
  );
}

export function Pagination({
  result,
  path,
  params,
}: {
  result: PaginationInfo;
  path: string;
  params: Record<string, string | number | undefined>;
}) {
  if (result.totalPages <= 1 && result.page <= 1) return null;

  function href(page: number) {
    return `${path}?${queryString({ ...params, page })}`;
  }

  return (
    <nav aria-label="Results pages" className="flex flex-wrap items-center gap-3">
      {result.page > 1 && (
        <Link className={ui.secondary} href={href(result.page - 1)}>Previous</Link>
      )}
      <p className={ui.muted}>
        {result.totalPages > 0 ? `Page ${result.page} of ${result.totalPages}` : "No results"}
      </p>
      {result.page < result.totalPages && (
        <Link className={ui.secondary} href={href(result.page + 1)}>Next</Link>
      )}
    </nav>
  );
}