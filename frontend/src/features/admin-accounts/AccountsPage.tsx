import Link from "next/link";
import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { AccountsTable } from "./AccountsTable";
import { EmptyList, ListPagination, LoadError, LoadingList } from "./ListStates";
import { listQuery } from "./query";
import { roleLabels, type Account, type ListResult, type SearchParams } from "./types";
import { ui } from "./ui";

export default function AccountsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<LoadingList />}>
        <Accounts searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Accounts({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const query = listQuery(await searchParams, ["search", "role", "status"]);
  const href = `/admin/accounts?${query}`;
  await requireUser(href, ["admin"]);

  let result: ListResult<Account> | undefined;
  let error: unknown;

  try {
    result = await serverApi<ListResult<Account>>(href);
  } catch (cause) {
    error = cause;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <h1 className={ui.title}>Accounts</h1>
        <Link className={ui.button} href="/admin/moderators" prefetch={false}>
          Create moderator
        </Link>
      </div>
      <form action="/admin/accounts" className={`${ui.card} grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-4`}>
        <div>
          <label htmlFor="account-search" className={ui.label}>Name or email</label>
          <input id="account-search" name="search" type="search" maxLength={100}
            defaultValue={query.get("search") ?? ""} className={ui.input} />
        </div>
        <div>
          <label htmlFor="account-role" className={ui.label}>Role</label>
          <select id="account-role" name="role" defaultValue={query.get("role") ?? ""} className={ui.input}>
            <option value="">All roles</option>
            {Object.entries(roleLabels).map(([role, label]) => (
              <option key={role} value={role}>{label}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="account-status" className={ui.label}>Status</label>
          <select id="account-status" name="status" defaultValue={query.get("status") ?? ""} className={ui.input}>
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="deactivated">Deactivated</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={ui.button}>Apply filters</button>
          <Link className={ui.secondary} href="/admin/accounts" prefetch={false}>Clear</Link>
        </div>
      </form>
      {result ? (
        <>
          {result.data.length > 0 ? (
            <AccountsTable key={query.toString()} accounts={result.data} />
          ) : (
            <EmptyList message="No accounts match these filters." href="/admin/accounts" />
          )}
          <ListPagination pagination={result.pagination} href="/admin/accounts" query={query.toString()} />
        </>
      ) : <LoadError error={error} href={href} />}
    </div>
  );
}