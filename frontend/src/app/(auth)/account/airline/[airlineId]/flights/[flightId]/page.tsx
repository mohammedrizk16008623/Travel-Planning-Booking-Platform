import { Suspense } from "react";
import { AirlineDesk } from "@/features/flights/AirlineDesk";
import { FlightCabinManager } from "@/features/flights/FlightCabinManager";
import { FlightScheduleForm } from "@/features/flights/FlightScheduleForm";
import { FlightStatusNotice } from "@/features/flights/FlightStatusNotice";
import { ownAirline } from "@/features/flights/own-airline";
import type { Airport, FlightDetails } from "@/features/flights/types";
import { flightUi as ui } from "@/features/flights/ui";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import { PageLoading } from "@/components/site/PageLoading";

type Params = Promise<{ airlineId: string; flightId: string }>;
export default function ManageFlightPage({ params }: { params: Params }) { return <main className={ui.page}><Suspense fallback={<PageLoading label="Loading the flight…" />}><Content params={params} /></Suspense></main>; }
async function Content({ params }: { params: Params }) {
  const { airlineId, flightId } = await params;
  await requireUser(`/account/airline/${airlineId}/flights/${flightId}`, ["airline_moderator"]);
  let flight: FlightDetails; let airports: Airport[];
  try { [flight, airports] = await Promise.all([serverApi<FlightDetails>(`/flights/${encodeURIComponent(flightId)}`), serverApi<Airport[]>("/airports"), ownAirline(airlineId)]); }
  catch (error) { return <p className={ui.error}>{errorMessage(error)}</p>; }
  if (flight.airline.id !== airlineId) return <p className={ui.error}>This flight does not belong to the selected airline.</p>;
  return <div className="space-y-8">
    <AirlineDesk eyebrow={`${flight.airline.name} · edit flight`} title={<>{flight.flightNumber} <span className="text-navy/55">{flight.departureAirport.iata} → {flight.arrivalAirport.iata}</span></>} note={<FlightStatusNotice status={flight.status} context="moderator" />} aside={<span />} back={{ href: `/account/airline/flights/${flight.id}`, label: "Back to bookings" }} />
    <FlightScheduleForm flight={flight} airports={airports} />
    <FlightCabinManager flight={flight} />
  </div>;
}
