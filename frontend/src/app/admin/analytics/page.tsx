import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";
import { Loading, LoadProblem } from "@/features/admin-moderation/components";
import { DateFilters } from "@/features/admin-moderation/DateFilters";
import { dateRangeError, money, queryString, readable, textParam } from "@/features/admin-moderation/format";
import type { Analytics, SearchParams } from "@/features/admin-moderation/types";

export const metadata: Metadata = { title: "Provider analytics | Administration" };

export default function AnalyticsPage({ searchParams }: { searchParams: SearchParams }) {
  return <main className={`${ui.page} space-y-6`}><div><h1 className={ui.title}>Provider analytics</h1><p className={ui.muted}>Paid bookings and revenue across airlines and hotels.</p></div><Suspense fallback={<Loading label="Calculating provider analytics…" />}><ProviderAnalytics searchParams={searchParams} /></Suspense></main>;
}

async function ProviderAnalytics({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const requested = { from: textParam(params.from), to: textParam(params.to), type: textParam(params.type) };
  const returnTo = `/admin/analytics?${queryString(requested)}`;
  await requireUser(returnTo, ["admin"]);
  const today = new Date();
  const to = requested.to || today.toISOString().slice(0, 10);
  const end = new Date(`${to}T00:00:00.000Z`);
  const from = requested.from || (Number.isFinite(end.getTime()) ? new Date(end.getTime() - 29 * 86400000).toISOString().slice(0, 10) : "");
  const type = requested.type === "hotel" || requested.type === "airline" ? requested.type : "";
  const problem = dateRangeError(from, to);
  const filters = <DateFilters key={queryString({ from, to, type })} mode="analytics" from={from} to={to} type={type} initialError={problem} />;
  if (problem) return filters;
  let result: Analytics;
  try { result = await serverApi(`/admin/analytics/providers?${queryString({ from, to, type })}`); }
  catch (error) { return <div className="space-y-5">{filters}<LoadProblem error={error} returnTo={returnTo} /></div>; }
  const formatMoney = (amount: number) => money(amount, result.currency);
  const totals = [
    ["Paid bookings", String(result.totals.bookings)],
    ["Later cancelled", String(result.totals.cancelled)],
    ["Gross revenue", formatMoney(result.totals.grossRevenue)],
    ["Refunds", formatMoney(result.totals.refunded)],
    ["Net revenue", formatMoney(result.totals.netRevenue)],
  ];

  return <div className="space-y-6">{filters}<p className={ui.muted}>{result.from} through {result.to} (UTC). Amounts are in platform settlement currency ({result.currency}).</p>
    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{totals.map(([label, value]) => <div key={label} className={ui.card}><dt className={ui.muted}>{label}</dt><dd className="mt-2 break-words text-xl font-semibold tabular-nums">{value}</dd></div>)}</dl>
    <section className={`${ui.card} space-y-4`}><div><h2 className={ui.subtitle}>Revenue by provider</h2><p className={ui.muted}>Sorted by net revenue. Refunds and cancellations refer to the bookings paid in this period, even if cancelled later.</p></div>
      {result.providers.length === 0 ? <p className={ui.muted}>No paid bookings in this period. Change the dates or provider type above.</p> : <div className="overflow-x-auto"><table className={ui.table}><caption className="sr-only">Provider bookings and revenue in {result.currency}</caption><thead><tr>{["Provider", "Type", "Paid bookings", "Cancelled", "Gross revenue", "Refunds", "Net revenue"].map((label) => <th key={label} scope="col" className={ui.th}>{label}</th>)}</tr></thead><tbody>{result.providers.map((provider) => <tr key={`${provider.providerType}:${provider.providerId}`}><th scope="row" className={ui.td}><span className="block min-w-36 font-medium">{provider.providerName}</span><span className={`${ui.muted} block break-all`}>{provider.providerId}</span></th><td className={ui.td}>{readable(provider.providerType)}</td><td className={`${ui.td} tabular-nums`}>{provider.bookings}</td><td className={`${ui.td} tabular-nums`}>{provider.cancelled}</td><td className={`${ui.td} whitespace-nowrap tabular-nums`}>{formatMoney(provider.grossRevenue)}</td><td className={`${ui.td} whitespace-nowrap tabular-nums`}>{formatMoney(provider.refunded)}</td><td className={`${ui.td} whitespace-nowrap font-semibold tabular-nums`}>{formatMoney(provider.netRevenue)}</td></tr>)}</tbody></table></div>}
    </section>
  </div>;
}
