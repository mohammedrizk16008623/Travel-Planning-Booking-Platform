import Link from "next/link";
import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { Loading, LoadProblem, Pagination } from "./components";
import { DateFilters } from "./DateFilters";
import {
  contentPath, dateRangeError, dateTime, isContentType,
  pageNumber, queryString, readable, textParam,
} from "./format";
import type { AuditLog, ListResult, SearchParams } from "./types";
import { ui } from "./ui";

export default function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={`${ui.page} space-y-6`}>
      <h1 className={ui.title}>Administrative audit log</h1>
      <Suspense fallback={<Loading label="Loading audit records…" />}>
        <Audit searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function detailValue(value: unknown): string {
  if (value == null) return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(detailValue).join(", ");
  if (typeof value === "object") {
    return Object.entries(value).map(([key, item]) => `${readable(key)}: ${detailValue(item)}`).join(" · ");
  }
  return String(value);
}

async function Audit({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const action = textParam(params.action).trim().toUpperCase();
  const startDate = textParam(params.startDate);
  const endDate = textParam(params.endDate);
  const page = pageNumber(params.page);
  const filters = { action, startDate, endDate };
  const href = `/admin/audit-logs?${queryString({ ...filters, page })}`;
  await requireUser(href, ["admin"]);

  const problem = dateRangeError(startDate, endDate);
  const form = (
    <DateFilters
      key={queryString(filters)}
      from={startDate}
      to={endDate}
      action={action}
      initialError={problem}
    />
  );
  if (problem) return form;

  const apiQuery = queryString({
    action,
    page,
    startDate: startDate ? `${startDate}T00:00:00.000Z` : undefined,
    endDate: endDate ? `${endDate}T23:59:59.999Z` : undefined,
  });

  let result: ListResult<AuditLog>;
  try {
    result = await serverApi<ListResult<AuditLog>>(`/admin/audit-logs?${apiQuery}`);
  } catch (error) {
    return <div className="space-y-5">{form}<LoadProblem error={error} returnTo={href} /></div>;
  }

  return (
    <div className="space-y-5">
      {form}
      <p className={ui.muted}>{result.pagination.total} matching records · newest first</p>
      {result.data.length === 0 ? (
        <div className={`${ui.card} space-y-3`}>
          <h2 className={ui.subtitle}>No audit records found</h2>
          <Link className={ui.secondary} href="/admin/audit-logs">Clear filters</Link>
        </div>
      ) : (
        <ol className="space-y-4">
          {result.data.map((log) => {
            const details = Object.entries(log.details ?? {});

            return (
              <li key={log._id} className={`${ui.card} space-y-4`}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className={ui.subtitle}>{readable(log.action)}</h2>
                  <time className={ui.muted} dateTime={log.createdAt}>{dateTime(log.createdAt)}</time>
                </div>
                <dl className="grid gap-3 text-sm sm:grid-cols-2">
                  <div><dt className={ui.muted}>Administrator</dt><dd>{log.adminName ?? "Deleted account"}</dd></div>
                  <div>
                    <dt className={ui.muted}>Target</dt>
                    <dd className="break-all">
                      {log.targetType ? readable(log.targetType) : "Platform"}
                      {(log.targetName ?? log.targetId) && `: ${log.targetName ?? log.targetId}`}
                    </dd>
                  </div>
                </dl>
                {log.targetType && log.targetId && isContentType(log.targetType) && (
                  <Link className={ui.secondary} href={contentPath(log.targetType, log.targetId)}>
                    Inspect content
                  </Link>
                )}
                {details.length > 0 && (
                  <details>
                    <summary className="cursor-pointer font-medium">Action details</summary>
                    <dl className="mt-3 space-y-2 text-sm">
                      {details.map(([key, value]) => (
                        <div key={key}>
                          <dt className={ui.muted}>{readable(key)}</dt>
                          <dd className="break-words">{detailValue(value)}</dd>
                        </div>
                      ))}
                    </dl>
                  </details>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <Pagination result={result.pagination} path="/admin/audit-logs" params={filters} />
    </div>
  );
}