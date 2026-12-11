import { Suspense } from "react";
import { AirlineDesk } from "@/features/flights/AirlineDesk";
import { FlightCreateForm } from "@/features/flights/FlightCreateForm";
import { ownAirline } from "@/features/flights/own-airline";
import type { Airport } from "@/features/flights/types";
import { flightUi as ui } from "@/features/flights/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import { PageLoading } from "@/components/site/PageLoading";

type Params = Promise<{ airlineId: string }>;
export default function NewFlightPage({ params }: { params: Params }) { return <main className={ui.page}><Suspense fallback={<PageLoading label="Loading the flight form…" />}><Content params={params} /></Suspense></main>; }
async function Content({ params }: { params: Params }) {
  const { airlineId } = await params;
  await requireUser(`/account/airline/${airlineId}/flights/new`, ["airline_moderator"]);
  let airports: Airport[];
  try { [airports] = await Promise.all([serverApi<Airport[]>("/airports"), ownAirline(airlineId)]); } catch (error) { return <p className={ui.error}>{errorMessage(error)}</p>; }
  return <div className="mx-auto max-w-3xl space-y-8"><AirlineDesk eyebrow="Airline operations" title="Schedule a flight" note="Route and local times first. Cabins, seats and fares come next." art="/art/flights/terminal-apron.webp" back={{ href: `/account/airline/${airlineId}`, label: "Back to the airline" }} /><FlightCreateForm airlineId={airlineId} airports={airports} /></div>;
}
