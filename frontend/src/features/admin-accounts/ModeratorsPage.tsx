import { Suspense } from "react";
import { requireUser, serverApi } from "@/features/platform/server";
import { LoadError, LoadingList } from "./ListStates";
import { ModeratorForm } from "./ModeratorForm";
import type { ListResult, Provider } from "./types";
import { ui } from "./ui";

export default function ModeratorsPage() {
  return (
    <main className={ui.page}>
      <Suspense fallback={<LoadingList />}>
        <CreateModerator />
      </Suspense>
    </main>
  );
}

/** Every provider without a moderator: the only ones the form can offer. */
async function unassignedProviders(): Promise<Provider[]> {
  const page = (number: number) =>
    serverApi<ListResult<Provider>>(`/admin/providers?unassigned=true&page=${number}`);
  const first = await page(1);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, first.pagination.totalPages - 1) }, (_, i) => page(i + 2)),
  );
  return [first, ...rest].flatMap((result) => result.data);
}

async function CreateModerator() {
  await requireUser("/admin/moderators", ["admin"]);
  let providers: Provider[] | undefined;
  let error: unknown;
  try {
    providers = await unassignedProviders();
  } catch (cause) {
    error = cause;
  }

  return (
    <div className="space-y-6">
      <h1 className={ui.title}>Create a moderator</h1>
      {providers ? <ModeratorForm providers={providers} /> : <LoadError error={error} href="/admin/moderators" />}
    </div>
  );
}
