import Link from "next/link";
import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { Loading, LoadProblem, Pagination } from "./components";
import {
  contentPath, dateTime, pageNumber, queryString, readable,
  reportStatuses, resolutionResults, textParam,
} from "./format";
import { ModerationActions } from "./ModerationActions";
import type { ContentReport, ListResult, SearchParams } from "./types";
import { ui } from "./ui";

export default function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={`${ui.page} space-y-6`}>
      <h1 className={ui.title}>Content reports</h1>
      <Suspense fallback={<Loading label="Loading reports…" />}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Reports({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const requested = textParam(params.status);
  const status = reportStatuses.find((value) => value === requested) ?? "open";
  const page = pageNumber(params.page);
  const href = `/admin/reports?${queryString({ status, page })}`;
  await requireUser(href, ["admin"]);

  let result: ListResult<ContentReport>;
  try {
    result = await serverApi<ListResult<ContentReport>>(href);
  } catch (error) {
    return <LoadProblem error={error} returnTo={href} />;
  }

  const done = textParam(params.done);
  const success = done === "dismiss" || done === "hide" || done === "delete"
    ? resolutionResults[done].message
    : "";

  return (
    <div className="space-y-5">
      {success && (
        <p role="status" className={ui.success}>
          {success} {params.cache === "pending" && "Public pages may take longer to refresh."}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Report status" className="flex flex-wrap gap-2">
          {reportStatuses.map((value) => (
            <Link
              key={value}
              className={status === value ? ui.button : ui.secondary}
              aria-current={status === value ? "page" : undefined}
              href={`/admin/reports?status=${value}`}
            >
              {readable(value)}
            </Link>
          ))}
        </nav>
        <Link className={ui.secondary} href="/admin/content">Inspect content by ID</Link>
      </div>
      <p className={ui.muted}>{result.pagination.total} {status} reports · newest first</p>
      {result.data.length === 0 ? (
        <div className={`${ui.card} space-y-3`}>
          <h2 className={ui.subtitle}>No reports on this page</h2>
          <Link className={ui.secondary} href={`/admin/reports?status=${status}`}>Go to first page</Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {result.data.map((report) => (
            <li key={report._id} className={`${ui.card} space-y-4`}>
              <div className="flex flex-wrap justify-between gap-2">
                <h2 className={ui.subtitle}>{readable(report.contentType)} report</h2>
                <span className={ui.muted}>{readable(report.status)}</span>
              </div>
              <p className="whitespace-pre-wrap break-words">{report.reason}</p>
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                <div><dt className={ui.muted}>Submitted</dt><dd>{dateTime(report.createdAt)}</dd></div>
                <div><dt className={ui.muted}>Reporter</dt><dd className="break-all">{report.reporterId}</dd></div>
                {report.resolvedAt && (
                  <div><dt className={ui.muted}>Resolved</dt><dd>{dateTime(report.resolvedAt)}</dd></div>
                )}
                {report.resolvedBy && (
                  <div><dt className={ui.muted}>Resolved by</dt><dd className="break-all">{report.resolvedBy}</dd></div>
                )}
              </dl>
              <Link className={ui.secondary} href={contentPath(report.contentType, report.contentId)}>
                Inspect {report.contentType}
              </Link>
              {report.status === "open" && (
                <ModerationActions
                  reportId={report._id}
                  contentType={report.contentType}
                  contentId={report.contentId}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      <Pagination result={result.pagination} path="/admin/reports" params={{ status }} />
    </div>
  );
}