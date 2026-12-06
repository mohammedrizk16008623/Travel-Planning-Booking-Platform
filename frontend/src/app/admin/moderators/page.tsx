import { Suspense } from "react";
import type { Metadata } from "next";
import { requireUser } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";
import { ModeratorForm } from "@/features/admin-accounts/ModeratorForm";
import { LoadingList } from "@/features/admin-accounts/ListStates";

export const metadata: Metadata = { title: "Create moderator" };

export default function ModeratorsPage() {
  return <main className={ui.page}><Suspense fallback={<LoadingList />}><CreateModerator /></Suspense></main>;
}

async function CreateModerator() {
  await requireUser("/admin/moderators", ["admin"]);
  return <><h1 className={ui.title}>Create a moderator</h1><p className={`${ui.muted} mb-6 mt-3`}>Give a hotel or airline representative access to their assigned provider.</p><ModeratorForm /></>;
}
