import Link from "next/link";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { ui } from "@/features/platform/ui";
import { queryString } from "./format";
import type { ListResult } from "./types";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <p role="status" className={`${ui.card} animate-pulse`}>{label}</p>;
}

export function LoadProblem({ error, returnTo }: { error: unknown; returnTo: string }) {
  const expired = error instanceof ApiError && error.status === 401;
  return <div role="alert" className={ui.error}>
    <p>{errorMessage(error)}</p>
    <Link className="mt-3 inline-block underline" href={expired ? `/session/refresh?next=${encodeURIComponent(returnTo)}` : returnTo} prefetch={false}>
      {expired ? "Restore session" : "Try again"}
    </Link>
  </div>;
}

export function Pagination({ result, path, params }: {
  result: ListResult<unknown>["pagination"];
  path: string;
  params?: Record<string, string | number | undefined>;
}) {
  if (result.totalPages <= 1) return null;
  return <nav aria-label="Pagination" className="flex flex-wrap items-center gap-3">
    {result.page > 1 && <Link className={ui.secondary} href={`${path}?${queryString({ ...params, page: result.page - 1 })}`}>Previous</Link>}
    <p className={ui.muted}>Page {result.page} of {result.totalPages} · {result.total} results</p>
    {result.page < result.totalPages && <Link className={ui.secondary} href={`${path}?${queryString({ ...params, page: result.page + 1 })}`}>Next</Link>}
  </nav>;
}
