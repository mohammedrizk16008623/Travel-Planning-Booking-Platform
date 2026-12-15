import { Suspense } from "react";
import { SessionRecovery } from "@/features/auth/SessionRecovery";
import { safeReturnTo } from "@/features/platform/navigation";
import type { SearchParams } from "@/features/platform/types";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
import { PageLoading } from "@/components/site/PageLoading";
export const metadata = { title: "Checking session" };
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <main className={ui.page}><Suspense fallback={<PageLoading label="Checking your session…" />}><Recovery searchParams={searchParams} /></Suspense></main>;
}
async function Recovery({ searchParams }: { searchParams: SearchParams }) {
  return <SessionRecovery next={safeReturnTo((await searchParams).next)} />;
}
