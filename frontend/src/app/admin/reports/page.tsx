import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";
import { Loading, LoadProblem, Pagination } from "@/features/admin-moderation/components";
import { contentPath, dateTime, pageNumber, queryString, readable, reportStatuses, textParam } from "@/features/admin-moderation/format";
import { ModerationActions } from "@/features/admin-moderation/ModerationActions";
import type { ContentReport, ListResult, ReportStatus, SearchParams } from "@/features/admin-moderation/types";

export const metadata: Metadata = { title: "Content reports | Administration" };

export default function ReportsPage({ searchParams }: { searchParams: SearchParams }) {
  return <main className={`${ui.page} space-y-6`}><div><h1 className={ui.title}>Content reports</h1><p className={ui.muted}>Review community reports and take an appropriate action.</p></div>
    <Suspense fallback={<Loading label="Loading reports…" />}><Reports searchParams={searchParams} /></Suspense>
  </main>;
}

async function Reports({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const rawStatus = textParam(params.status);
  const status: ReportStatus = reportStatuses.includes(rawStatus as ReportStatus) ? rawStatus as ReportStatus : "open";
  const page = pageNumber(params.page);
  const query = queryString({ status, page });
  const returnTo = `/admin/reports?${query}`;
  await requireUser(returnTo, ["admin"]);
  let result: ListResult<ContentReport>;
  try { result = await serverApi(`/admin/reports?${query}`); }
  catch (error) { return <LoadProblem error={error} returnTo={returnTo} />; }
  const success = { dismiss: "Report dismissed.", hide: "Content hidden and its open reports resolved.", delete: "Content deleted and its open reports resolved." }[textParam(params.done)];

  return <div className="space-y-5">
    {success && <p role="status" className={ui.success}>{success}</p>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <nav aria-label="Report status" className="flex flex-wrap gap-2">{reportStatuses.map((value) => <Link key={value} className={status === value ? ui.button : ui.secondary} aria-current={status === value ? "page" : undefined} href={`/admin/reports?status=${value}`}>{readable(value)}</Link>)}</nav>
      <Link className={ui.secondary} href="/admin/content">Inspect content by ID</Link>
    </div>
    <p className={ui.muted}>{result.pagination.total} {status} report{result.pagination.total === 1 ? "" : "s"} · newest first</p>
    {result.data.length === 0 ? <div className={`${ui.card} space-y-2`}><h2 className={ui.subtitle}>No reports on this page</h2><p className={ui.muted}>Choose another status or return to the first page.</p><Link className={ui.secondary} href={`/admin/reports?status=${status}`}>Refresh {status} reports</Link></div> : <ul className="space-y-4">{result.data.map((report) => <li key={report._id} className={`${ui.card} space-y-4`}>
      <div className="flex flex-wrap justify-between gap-2"><h2 className={ui.subtitle}>{readable(report.contentType)} report</h2><span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-800">{readable(report.status)}</span></div>
      <p className="whitespace-pre-wrap break-words">{report.reason}</p>
      <dl className="grid gap-2 text-sm sm:grid-cols-2"><div><dt className={ui.muted}>Submitted</dt><dd>{dateTime(report.createdAt)}</dd></div><div><dt className={ui.muted}>Reporter</dt><dd className="break-all">{report.reporterId}</dd></div>{report.resolvedAt && <div><dt className={ui.muted}>Resolved</dt><dd>{dateTime(report.resolvedAt)}</dd></div>}{report.resolvedBy && <div><dt className={ui.muted}>Resolved by</dt><dd className="break-all">{report.resolvedBy}</dd></div>}</dl>
      <Link className={ui.secondary} href={contentPath(report.contentType, report.contentId)}>Inspect {report.contentType}</Link>
      {report.status === "open" && <ModerationActions reportId={report._id} contentType={report.contentType} contentId={report.contentId} />}
    </li>)}</ul>}
    <Pagination result={result.pagination} path="/admin/reports" params={{ status }} />
  </div>;
}
