import { Suspense } from "react";
import { AirlineCreateForm } from "@/features/flights/AirlineForms";
import { flightUi as ui } from "@/features/flights/ui";
import { requireUser } from "@/features/platform/server";
import { PageLoading } from "@/components/site/PageLoading";

export const metadata = { title: "Create airline | contrail" };

export default function NewAirlinePage() {
  return <main className={ui.page}><Suspense fallback={<PageLoading label="Loading airline form..." />}><Content /></Suspense></main>;
}

async function Content() {
  await requireUser("/admin/airlines/new", ["admin"]);
  return <div className="mx-auto max-w-2xl space-y-6">
    <header><p className={ui.eyebrow}>Administration</p><h1 className={ui.title}>Create an airline</h1><p className={ui.muted}>Add the provider profile before assigning its moderator.</p></header>
    <AirlineCreateForm />
  </div>;
}

