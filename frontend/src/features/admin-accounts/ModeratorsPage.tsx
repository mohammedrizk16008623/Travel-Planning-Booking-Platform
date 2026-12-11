import { Suspense } from "react";
import { requireUser } from "@/features/platform/server";
import { LoadingList } from "./ListStates";
import { ModeratorForm } from "./ModeratorForm";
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

async function CreateModerator() {
  await requireUser("/admin/moderators", ["admin"]);

  return (
    <div className="space-y-6">
      <h1 className={ui.title}>Create a moderator</h1>
      <ModeratorForm />
    </div>
  );
}