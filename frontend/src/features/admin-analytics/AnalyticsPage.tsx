import Link from "next/link";
import { Suspense } from "react";
import { Loading, LoadProblem } from "@/features/admin-moderation/components";
import { dateRangeError, money, queryString, textParam } from "@/features/admin-moderation/format";
import { requireUser, serverApi } from "@/features/platform/server";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
type ProviderType = "airline" | "hotel";

interface Totals {
  bookings: number;
  cancelled: number;
  grossRevenue: number;
  refunded: number;
  netRevenue: number;
}

interface ProviderStats extends Totals {
  providerType: ProviderType;
  providerId: string;
  providerName: string;
}

interface AnalyticsResult {
  from: string;
  to: string;
  currency: string;
  totals: Totals;
  providers: ProviderStats[];
}

interface Filters {
  from: string;
  to: string;
  type: string;
}

export default function AnalyticsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={`${ui.page} space-y-6`}>
      <h1 className={ui.title}>Provider analytics</h1>
      <Suspense fallback={<Loading label="Loading provider analytics…" />}>
        <Analytics searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Analytics({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const filters = {
    from: textParam(params.from),
    to: textParam(params.to),
    type: textParam(params.type),
  };

  const query = queryString(filters);
  const returnTo = query ? `/admin/analytics?${query}` : "/admin/analytics";
  await requireUser(returnTo, ["admin"]);

  const problem = dateRangeError(filters.from, filters.to)
    ?? (filters.type && filters.type !== "airline" && filters.type !== "hotel"
      ? "Choose Airlines, Hotels, or All providers."
      : undefined);

  if (problem) {
    return (
      <div className="space-y-5">
        <AnalyticsFilters filters={filters} />
        <p role="alert" className={ui.error}>{problem}</p>
      </div>
    );
  }

  let result: AnalyticsResult;
  try {
    const endpoint = "/admin/analytics/providers";
    result = await serverApi<AnalyticsResult>(query ? `${endpoint}?${query}` : endpoint);
  } catch (error) {
    return (
      <div className="space-y-5">
        <AnalyticsFilters filters={filters} />
        <LoadProblem error={error} returnTo={returnTo} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AnalyticsFilters filters={{ ...filters, from: result.from, to: result.to }} />
      <p className={ui.muted}>
        {result.from} through {result.to} (UTC, inclusive). Bookings are counted by payment date.
        Later cancellations and refunds are attributed to those bookings.
      </p>
      <AnalyticsResults result={result} />
    </div>
  );
}

function AnalyticsFilters({ filters }: { filters: Filters }) {
  return (
    <form action="/admin/analytics" method="get" className={`${ui.card} space-y-4`}>
      <div className="grid gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="analytics-from" className={ui.label}>From (UTC)</label>
          <input id="analytics-from" name="from" type="date" className={ui.input}
            defaultValue={filters.from} />
        </div>
        <div>
          <label htmlFor="analytics-to" className={ui.label}>Through (UTC)</label>
          <input id="analytics-to" name="to" type="date" className={ui.input}
            defaultValue={filters.to} />
        </div>
        <div>
          <label htmlFor="analytics-type" className={ui.label}>Provider type</label>
          <select id="analytics-type" name="type" className={ui.input} defaultValue={filters.type}>
            <option value="">All providers</option>
            <option value="airline">Airlines</option>
            <option value="hotel">Hotels</option>
          </select>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.button}>Apply filters</button>
        <Link href="/admin/analytics" className={ui.secondary}>Reset filters</Link>
      </div>
    </form>
  );
}

function AnalyticsResults({ result }: { result: AnalyticsResult }) {
  const { totals, providers, currency } = result;
  const summary = [
    ["Paid bookings", String(totals.bookings)],
    ["Later cancelled", String(totals.cancelled)],
    ["Gross revenue", money(totals.grossRevenue, currency)],
    ["Refunds", money(totals.refunded, currency)],
    ["Net revenue", money(totals.netRevenue, currency)],
  ];

  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {summary.map(([label, value]) => (
          <div key={label} className={ui.card}>
            <dt className={ui.muted}>{label}</dt>
            <dd className="mt-2 break-words text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <section className={`${ui.card} min-w-0 space-y-4`}>
        <h2 className={ui.subtitle}>Revenue by provider</h2>
        {providers.length === 0 ? (
          <p className={ui.muted}>No paid bookings match this period and provider type.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className={ui.table}>
              <caption className="sr-only">Provider bookings and revenue in {currency}</caption>
              <thead>
                <tr>
                  {["Provider", "Type", "Paid bookings", "Cancelled", "Gross revenue", "Refunds", "Net revenue"].map(
                    (label) => <th key={label} scope="col" className={ui.th}>{label}</th>,
                  )}
                </tr>
              </thead>
              <tbody>
                {providers.map((provider) => (
                  <tr key={`${provider.providerType}:${provider.providerId}`}>
                    <th scope="row" className={`${ui.td} min-w-36 font-medium`}>{provider.providerName}</th>
                    <td className={ui.td}>{provider.providerType === "airline" ? "Airline" : "Hotel"}</td>
                    <td className={`${ui.td} tabular-nums`}>{provider.bookings}</td>
                    <td className={`${ui.td} tabular-nums`}>{provider.cancelled}</td>
                    <td className={`${ui.td} whitespace-nowrap`}>{money(provider.grossRevenue, currency)}</td>
                    <td className={`${ui.td} whitespace-nowrap`}>{money(provider.refunded, currency)}</td>
                    <td className={`${ui.td} whitespace-nowrap font-semibold`}>{money(provider.netRevenue, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}