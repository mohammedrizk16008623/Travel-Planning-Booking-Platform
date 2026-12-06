import { Suspense } from "react";
import { SessionRecovery } from "@/features/auth/SessionRecovery";
import { safeReturnTo } from "@/features/platform/navigation";
import type { SearchParams } from "@/features/platform/types";
import { ui } from "@/features/platform/ui";
export const metadata = { title: "Checking session" };
export default function Page({ searchParams }: { searchParams: SearchParams }) {
  return <main className={ui.page}><Suspense fallback={<p role="status">Checking your session…</p>}><Recovery searchParams={searchParams} /></Suspense></main>;
}
async function Recovery({ searchParams }: { searchParams: SearchParams }) {
  return <SessionRecovery next={safeReturnTo((await searchParams).next)} />;
}
