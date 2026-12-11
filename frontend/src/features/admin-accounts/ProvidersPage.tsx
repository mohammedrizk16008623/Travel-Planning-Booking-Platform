import { Suspense } from "react";
import { requireUser } from "@/features/platform/server";
import { LoadingList } from "./ListStates";
import { ProviderForm } from "./ProviderForm";
import { first } from "./query";
import type { SearchParams } from "./types";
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
  const params = await searchParams;
  const id = first(params.id);
  const type = first(params.type) === "airline" ? "airline" : "hotel";
  const query = new URLSearchParams({ type, id });
  await requireUser(`/admin/providers?${query}`, ["admin"]);

  return (
    <div className="space-y-6">
      <h1 className={ui.title}>Provider availability</h1>
      <ProviderForm key={`${type}:${id}`} initialId={id} initialType={type} />
    </div>
  );
}