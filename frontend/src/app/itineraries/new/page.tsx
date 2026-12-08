import Link from "next/link";
import { Suspense } from "react";

import { ItineraryForm } from "@/features/itineraries/components/ItineraryForm";
import { Loading, Problem } from "@/features/itineraries/components/States";
import { loadReference } from "@/features/itineraries/server";
import { ui } from "@/features/itineraries/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser } from "@/features/platform/server";

export const metadata = { title: "New trip" };

/** ITN-01: create an itinerary; it starts private, with no days */
export default function NewItineraryPage() {
  return (
    <main className={ui.page}>
      <Link href="/itineraries" className={`${ui.ghost} mb-6`}>
        ← My trips
      </Link>
      <Suspense fallback={<Loading />}>
        <NewItinerary />
      </Suspense>
    </main>
  );
}

async function NewItinerary() {
  await requireUser("/itineraries/new", ["user"]);
  let countries;
  try {
    countries = (await loadReference()).countries;
  } catch (error) {
    return <Problem message={errorMessage(error)} />;
  }
  return (
    <section className="panel mx-auto mt-4 max-w-3xl p-6 sm:p-8">
      <p className={ui.label}>New trip</p>
      <h1 className={`${ui.title} mb-6`}>Where are you going?</h1>
      <ItineraryForm countries={countries} />
      <p className={`${ui.muted} mt-6`}>New trips are private. You can make one public once it is ready.</p>
    </section>
  );
}
