import { Suspense } from "react";
import { SearchForm } from "@/features/flights/SearchForm";
import { SearchResults } from "@/features/flights/SearchResults";
import { backendSearchQuery, normalizeFlightSearch, validateFlightSearch } from "@/features/flights/search";
import type { Airport, FlightSearchPage } from "@/features/flights/types";
import { flightUi as ui } from "@/features/flights/ui";
import { errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export default function FlightsPage({ searchParams }: { searchParams: SearchParams }) { return <main className={ui.page}><Suspense fallback={<p>Loading flight search...</p>}><Content searchParams={searchParams} /></Suspense></main>; }
async function Content({ searchParams }: { searchParams: SearchParams }) {
  const search = normalizeFlightSearch(await searchParams); let airports: Airport[];
  try { airports = await serverApi<Airport[]>("/airports"); } catch (error) { return <p className={ui.error}>{errorMessage(error)}</p>; }
  const submitted = Boolean(search.departureAirport || search.arrivalAirport || search.departureDate); const errors = submitted ? validateFlightSearch(search) : [];
  let result: FlightSearchPage | null = null; let requestError = "";
  if (submitted && !errors.length) try { result = await serverApi<FlightSearchPage>(`/flights/search?${backendSearchQuery(search)}`); } catch (error) { requestError = errorMessage(error); }
  return <div className="space-y-8"><header><p className={ui.eyebrow}>Airport to airport</p><h1 className={ui.title}>Find your next flight</h1></header><SearchForm airports={airports} values={search} />{errors.length > 0 && <div className={ui.error}>{errors.map((error) => <p key={error}>{error}</p>)}</div>}{requestError && <p className={ui.error}>{requestError}</p>}{result && <SearchResults page={result} search={search} />}</div>;
}
