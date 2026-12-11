import { Suspense } from "react";
import { FlightCreateForm } from "@/features/flights/FlightCreateForm";
import type { Airport } from "@/features/flights/types";
import { flightUi as ui } from "@/features/flights/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";

type Params = Promise<{ airlineId: string }>;
export default function NewFlightPage({ params }: { params: Params }) { return <main className={ui.page}><Suspense fallback={<p>Loading flight form...</p>}><Content params={params} /></Suspense></main>; }
async function Content({ params }: { params: Params }) {
  const { airlineId } = await params;
  await requireUser(`/account/airline/${airlineId}/flights/new`, ["airline_moderator"]);
  let airports: Airport[];
  try { airports = await serverApi<Airport[]>("/airports"); } catch (error) { return <p className={ui.error}>{errorMessage(error)}</p>; }
  return <div className="mx-auto max-w-3xl space-y-6"><header><p className={ui.eyebrow}>Airline operations</p><h1 className={ui.title}>Schedule a flight</h1></header><FlightCreateForm airlineId={airlineId} airports={airports} /></div>;
}
