import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";
import { Loading, LoadProblem, Pagination } from "@/features/admin-moderation/components";
import { DateFilters } from "@/features/admin-moderation/DateFilters";
import { contentPath, contentTypes, dateRangeError, dateTime, pageNumber, queryString, readable, textParam } from "@/features/admin-moderation/format";
import type { AuditLog, ContentType, ListResult, SearchParams } from "@/features/admin-moderation/types";

export const metadata: Metadata = { title: "Audit logs | Administration" };

export default function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  return <main className={`${ui.page} space-y-6`}><div><h1 className={ui.title}>Administrative audit log</h1><p className={ui.muted}>Review who acted, what changed, and when.</p></div><Suspense fallback={<Loading label="Loading audit records…" />}><Audit searchParams={searchParams} /></Suspense></main>;
}

function detailValue(value: unknown): string {
  if (value == null) return "None";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(detailValue).join(", ");
  if (typeof value === "object") return Object.entries(value).map(([key, item]) => `${readable(key)}: ${detailValue(item)}`).join("; ");
  return String(value);
}

async function Audit({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const action = textParam(params.action);
  const startDate = textParam(params.startDate);
  const endDate = textParam(params.endDate);
  const page = pageNumber(params.page);
  const filters = { action, startDate, endDate };
  const returnTo = `/admin/audit-logs?${queryString({ ...filters, page })}`;
  await requireUser(returnTo, ["admin"]);
  const problem = dateRangeError(startDate, endDate);
  const form = <DateFilters key={queryString(filters)} mode="audit" from={startDate} to={endDate} action={action} initialError={problem} />;
  if (problem) return form;
  let result: ListResult<AuditLog>;
  try {
    // The API uses an inclusive instant; include the whole final UTC day.
    result = await serverApi(`/admin/audit-logs?${queryString({ action, page, startDate: startDate ? `${startDate}T00:00:00.000Z` : undefined, endDate: endDate ? `${endDate}T23:59:59.999Z` : undefined })}`);
  } catch (error) { return <div className="space-y-5">{form}<LoadProblem error={error} returnTo={returnTo} /></div>; }

  return <div className="space-y-5">{form}<p className={ui.muted}>{result.pagination.total} matching records · newest first</p>
    {result.data.length === 0 ? <div className={`${ui.card} space-y-3`}><h2 className={ui.subtitle}>No audit records found</h2><p className={ui.muted}>Try a wider date range or a different action.</p><Link className={ui.secondary} href="/admin/audit-logs">Clear filters</Link></div> : <ol className="space-y-4">{result.data.map((log) => <li key={log._id} className={`${ui.card} space-y-4`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className={ui.subtitle}>{readable(log.action)}</h2><time className={ui.muted} dateTime={log.createdAt}>{dateTime(log.createdAt)}</time></div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2"><div><dt className={ui.muted}>Administrator</dt><dd className="break-all">{log.adminId}</dd></div><div><dt className={ui.muted}>Target</dt><dd className="break-all">{log.targetType ? readable(log.targetType) : "Platform"}{log.targetId ? ` · ${log.targetId}` : ""}</dd></div></dl>
      {log.targetType && log.targetId && contentTypes.includes(log.targetType as ContentType) && <Link className={ui.secondary} href={contentPath(log.targetType, log.targetId)}>Inspect content</Link>}
      {Object.keys(log.details ?? {}).length > 0 && <details><summary className="cursor-pointer font-medium">Action details</summary><dl className="mt-3 space-y-2 text-sm">{Object.entries(log.details).map(([key, value]) => <div key={key}><dt className={ui.muted}>{readable(key)}</dt><dd className="break-words">{detailValue(value)}</dd></div>)}</dl></details>}
    </li>)}</ol>}
    <Pagination result={result.pagination} path="/admin/audit-logs" params={filters} />
  </div>;
}
