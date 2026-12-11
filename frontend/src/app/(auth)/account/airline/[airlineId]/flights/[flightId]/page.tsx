import { Suspense } from "react";
import { FlightCabinManager } from "@/features/flights/FlightCabinManager";
import type { FlightDetails } from "@/features/flights/types";
import { flightUi as ui } from "@/features/flights/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";

type Params = Promise<{ airlineId: string; flightId: string }>;
export default function ManageFlightPage({ params }: { params: Params }) { return <main className={ui.page}><Suspense fallback={<p>Loading flight management...</p>}><Content params={params} /></Suspense></main>; }
async function Content({ params }: { params: Params }) {
  const { airlineId, flightId } = await params;
  await requireUser(`/account/airline/${airlineId}/flights/${flightId}`, ["airline_moderator"]);
  let flight: FlightDetails;
  try { flight = await serverApi<FlightDetails>(`/flights/${encodeURIComponent(flightId)}`); }
  catch (error) { return <p className={ui.error}>{errorMessage(error)}</p>; }
  if (flight.airline.id !== airlineId) return <p className={ui.error}>This flight does not belong to the selected airline.</p>;
  return <div className="space-y-8"><header><p className={ui.eyebrow}>{flight.status}</p><h1 className={ui.title}>{flight.flightNumber}</h1><p className={ui.muted}>{flight.departureAirport.iata} to {flight.arrivalAirport.iata}</p></header><FlightCabinManager flight={flight} /></div>;
}
