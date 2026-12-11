import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AirlineProfileForm } from "@/features/flights/AirlineForms";
import { BaggagePolicyForm } from "@/features/flights/BaggagePolicyForm";
import type { AirlineProfile } from "@/features/flights/types";
import { flightUi as ui } from "@/features/flights/ui";
import { ApiError, errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";

type Params = Promise<{ airlineId: string }>;
export default function AirlinePage({ params }: { params: Params }) { return <main className={ui.page}><Suspense fallback={<p>Loading airline workspace...</p>}><Content params={params} /></Suspense></main>; }
async function Content({ params }: { params: Params }) {
  const { airlineId } = await params;
  await requireUser(`/account/airline/${airlineId}`, ["airline_moderator"]);
  let airline: AirlineProfile;
  try { airline = await serverApi(`/airlines/${encodeURIComponent(airlineId)}`); }
  catch (error) { if (error instanceof ApiError && error.status === 404) notFound(); return <p className={ui.error}>{errorMessage(error)}</p>; }
  return <div className="space-y-8">
    <header className="flex flex-wrap items-end justify-between gap-5"><div><p className={ui.eyebrow}>Airline moderator</p><h1 className={ui.title}>{airline.name}</h1><p className={ui.muted}>{airline.code} - {airline.isActive ? "Active" : "Inactive"}</p></div><Link className="btn-slant" href={`/account/airline/${airline.id}/flights/new`}><span>Schedule a flight</span></Link></header>
    {!airline.isActive && <p className={ui.error}>This airline is inactive. Its flights cannot be booked until an administrator activates it.</p>}
    <div className="grid gap-6 lg:grid-cols-2"><AirlineProfileForm airline={airline} /><BaggagePolicyForm airlineId={airline.id} /></div>
  </div>;
}
