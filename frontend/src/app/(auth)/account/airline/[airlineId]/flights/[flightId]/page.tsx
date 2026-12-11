import { Suspense } from "react";
import { FlightCabinManager } from "@/features/flights/FlightCabinManager";
import { FlightScheduleForm } from "@/features/flights/FlightScheduleForm";
import { FlightStatusNotice } from "@/features/flights/FlightStatusNotice";
import type { Airport, FlightDetails } from "@/features/flights/types";
import { flightUi as ui } from "@/features/flights/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";

type Params = Promise<{ airlineId: string; flightId: string }>;
export default function ManageFlightPage({ params }: { params: Params }) { return <main className={ui.page}><Suspense fallback={<p>Loading flight management...</p>}><Content params={params} /></Suspense></main>; }
async function Content({ params }: { params: Params }) {
  const { airlineId, flightId } = await params;
  await requireUser(`/account/airline/${airlineId}/flights/${flightId}`, ["airline_moderator"]);
  let flight: FlightDetails; let airports: Airport[];
  try { [flight, airports] = await Promise.all([serverApi<FlightDetails>(`/flights/${encodeURIComponent(flightId)}`), serverApi<Airport[]>("/airports")]); }
  catch (error) { return <p className={ui.error}>{errorMessage(error)}</p>; }
  if (flight.airline.id !== airlineId) return <p className={ui.error}>This flight does not belong to the selected airline.</p>;
  return <div className="space-y-8"><header className="space-y-4"><div><p className={ui.eyebrow}>Flight management</p><h1 className={ui.title}>{flight.flightNumber}</h1><p className={ui.muted}>{flight.departureAirport.iata} to {flight.arrivalAirport.iata}</p></div><FlightStatusNotice status={flight.status} context="moderator" /></header><FlightScheduleForm flight={flight} airports={airports} /><FlightCabinManager flight={flight} /></div>;
}
