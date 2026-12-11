// Home: the hero and map, featured routes, and the itinerary with its travel journal.
// Checkout's 3D kiosk now lives on /checkout.
import FeaturedSky from "@/components/home/FeaturedSky";
import HomeStory from "@/components/home/HomeStory";
import PosterFooter from "@/components/home/PosterFooter";
import TripShowcase from "@/components/home/TripShowcase";
import UnfoldedTrip from "@/components/home/UnfoldedTrip";
import Navbar from "@/components/site/Navbar";
import { AIRPORTS, homeAirports, type AirportRecord } from "@/data/airports";
import { serverApi } from "@/features/platform/server";
import { Suspense } from "react";

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        <Suspense fallback={<HomeStory airports={AIRPORTS} />}>
          <LiveHomeStory />
        </Suspense>
        {/* Featured Routes and the Tokyo itinerary share one sky. */}
        <div className="relative isolate">
          <FeaturedSky />
          <TripShowcase />
          <UnfoldedTrip />
        </div>
      </main>
      <PosterFooter />
    </>
  );
}

async function LiveHomeStory() {
  let records: AirportRecord[] = [];
  try {
    records = await serverApi<AirportRecord[]>("/airports");
  } catch {
    // Keep the homepage usable while the API is temporarily unavailable.
  }
  return <HomeStory airports={homeAirports(records)} />;
}
