import { Suspense } from "react";
import { SearchForm } from "@/features/flights/SearchForm";
import { SearchResults } from "@/features/flights/SearchResults";
import { backendSearchQuery, normalizeFlightSearch, validateFlightSearch } from "@/features/flights/search";
import type { Airport, FlightDetails, FlightSearchResponse } from "@/features/flights/types";
import { flightUi as ui } from "@/features/flights/ui";
import { errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
import { PageLoading } from "@/components/site/PageLoading";
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export default function FlightsPage({ searchParams }: { searchParams: SearchParams }) { return <main className={ui.page}><Suspense fallback={<PageLoading label="Loading flight search…" />}><Content searchParams={searchParams} /></Suspense></main>; }
async function Content({ searchParams }: { searchParams: SearchParams }) {
  const search = normalizeFlightSearch(await searchParams); let airports: Airport[];
  try { airports = await serverApi<Airport[]>("/airports"); } catch (error) { return <p className={ui.error}>{errorMessage(error)}</p>; }
  const submitted = Boolean(search.departureAirport || search.arrivalAirport || search.departureDate); const errors = submitted ? validateFlightSearch(search) : [];
  let result: FlightSearchResponse | null = null; let requestError = "";
  if (submitted && !errors.length) try { result = await serverApi<FlightSearchResponse>(`/flights/search?${backendSearchQuery(search)}`); } catch (error) { requestError = errorMessage(error); }
  // FLT-12: a return must leave after the chosen outbound lands (the backend refuses the pair otherwise)
  let outboundLands: string | undefined;
  if (result?.tripType === "round-trip" && /^[a-f\d]{24}$/i.test(search.outbound)) {
    const chosen = search.outbound;
    outboundLands = result.outbound.items.find((f) => f.id === chosen)?.arrivalTimeUtc;
    if (!outboundLands) try { outboundLands = (await serverApi<FlightDetails>(`/flights/${encodeURIComponent(chosen)}`)).arrivalTimeUtc; } catch { /* the booking page checks it again */ }
  }
  return <div className="space-y-8"><header className="space-y-2"><p className={ui.eyebrow}>Airport to airport</p><h1 className={ui.title}>Find your next flight</h1><p className={ui.muted}>Times are local to each airport. Pick a fare to see the flight and book.</p></header><SearchForm airports={airports} values={search} />{errors.length > 0 && <div role="alert" className={ui.error}>{errors.map((error) => <p key={error}>{error}</p>)}</div>}{requestError && <p role="alert" className={ui.error}>{requestError}</p>}{result && (result.tripType === "round-trip" ? <div className="space-y-10"><SearchResults page={result.outbound} search={search} leg="outbound" title="Outbound flights" /><SearchResults page={result.return} search={search} leg="return" title="Return flights" outboundLands={outboundLands} /></div> : <SearchResults page={result} search={search} leg="outbound" title="Available flights" />)}</div>;
}
