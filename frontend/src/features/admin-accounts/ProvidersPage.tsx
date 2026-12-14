import Link from "next/link";
import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { EmptyList, ListPagination, LoadError, LoadingList } from "./ListStates";
import { ProvidersTable } from "./ProvidersTable";
import { listQuery } from "./query";
import type { ListResult, Provider, SearchParams } from "./types";
import { ui } from "./ui";

export default function ProvidersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<LoadingList />}>
        <Providers searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Providers({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = listQuery(await searchParams, ["search", "type", "active"]);
  const href = `/admin/providers?${query}`;
  await requireUser(href, ["admin"]);

  let result: ListResult<Provider> | undefined;
  let error: unknown;
  try {
    result = await serverApi<ListResult<Provider>>(href);
  } catch (cause) {
    error = cause;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={ui.title}>Hotels and airlines</h1>
        <div className="flex flex-wrap gap-2">
          <Link className={ui.secondary} href="/admin/airlines/new" prefetch={false}>Add airline</Link>
          <Link className={ui.secondary} href="/admin/hotels/new" prefetch={false}>Add hotel</Link>
        </div>
      </div>
      <form action="/admin/providers" className={`${ui.card} grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4`}>
        <div>
          <label htmlFor="provider-search" className={ui.label}>Name</label>
          <input id="provider-search" name="search" type="search" maxLength={100}
            defaultValue={query.get("search") ?? ""} className={ui.input} />
        </div>
        <div>
          <label htmlFor="provider-type" className={ui.label}>Type</label>
          <select id="provider-type" name="type" defaultValue={query.get("type") ?? ""} className={ui.input}>
            <option value="">Hotels and airlines</option>
            <option value="hotel">Hotels</option>
            <option value="airline">Airlines</option>
          </select>
        </div>
        <div>
          <label htmlFor="provider-active" className={ui.label}>Availability</label>
          <select id="provider-active" name="active" defaultValue={query.get("active") ?? ""} className={ui.input}>
            <option value="">All</option>
            <option value="true">Active</option>
            <option value="false">Deactivated</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={ui.button}>Apply filters</button>
          <Link className={ui.secondary} href="/admin/providers" prefetch={false}>Clear</Link>
        </div>
      </form>
      {result ? (
        <>
          {result.data.length > 0 ? (
            <ProvidersTable key={query.toString()} providers={result.data} />
          ) : (
            <EmptyList message="No hotels or airlines match these filters." href="/admin/providers" />
          )}
          <ListPagination pagination={result.pagination} href="/admin/providers" query={query.toString()} />
        </>
      ) : <LoadError error={error} href={href} />}
    </div>
  );
}
