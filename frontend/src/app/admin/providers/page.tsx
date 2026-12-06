import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";
import { ProviderForm } from "@/features/admin-accounts/ProviderForm";
import { LoadingList } from "@/features/admin-accounts/ListStates";
import { first } from "@/features/admin-accounts/query";
import type { SearchParams } from "@/features/admin-accounts/types";

export const metadata: Metadata = { title: "Provider availability" };

export default function ProvidersPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return <main className={ui.page}><Suspense fallback={<LoadingList />}><Providers searchParams={searchParams} /></Suspense></main>;
}

async function Providers({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const params = await searchParams;
  const id = first(params.id);
  const type = first(params.type) === "airline" ? "airline" : "hotel";
  await requireUser(`/admin/providers?${new URLSearchParams({ type, id })}`, ["admin"]);
  return <><h1 className={ui.title}>Provider availability</h1><p className={`${ui.muted} mb-6 mt-3`}>Manage whether a hotel or airline can accept new bookings.</p><ProviderForm key={`${type}:${id}`} initialId={id} initialType={type} /></>;
}
