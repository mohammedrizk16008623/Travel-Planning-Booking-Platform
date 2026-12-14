import Link from "next/link";
import { Suspense } from "react";

import { loadPlaces } from "@/features/hotels/places";
import { Stars } from "@/features/hotels/states";
import { HotelProfileForm } from "@/features/hotels/manage/HotelProfileForm";
import { PhotoManager } from "@/features/hotels/manage/PhotoManager";
import { PolicyForm } from "@/features/hotels/manage/PolicyForm";
import { HotelWorkspace } from "@/features/hotels/manage/workspace";
import { Loading } from "@/features/hotels/states";
import { ui } from "@/features/hotels/ui";

export const metadata = { title: "Hotel moderator dashboard" };

export default function Page() {
  return <main className={ui.page}><Suspense fallback={<Loading />}><Overview /></Suspense></main>;
}

async function Overview() {
  const places = await loadPlaces();
  return (
    <HotelWorkspace tab="" title="Manage your hotel's profile, photos and policies.">
      {(hotel) => {
        const activeRooms = hotel.rooms.filter((r) => r.isActive).length;
        const withoutDates = hotel.rooms.filter((r) => r.isActive && !r.ranges.some((x) => x.type === "BOOKABLE")).length;
        return (
          <>
            <section className="grid gap-4 sm:grid-cols-3" aria-label="Summary">
              <div className={ui.card}>
                <p className={ui.muted}>Listing</p>
                <p className="mt-1 font-semibold">{places.city(hotel.cityId)}, {places.country(hotel.countryCode)}</p>
                <Stars count={hotel.starClass} />
                <Link href={`/hotels/${hotel._id}`} className={`${ui.ghost} mt-3`}>View public page →</Link>
              </div>
              <div className={ui.card}>
                <p className={ui.muted}>Rooms</p>
                <p className="mt-1 text-2xl font-semibold">{activeRooms} active</p>
                <p className={ui.muted}>{hotel.rooms.length - activeRooms} deactivated</p>
                {withoutDates > 0 && <p className={`${ui.note} mt-2`}>{withoutDates} with no bookable dates</p>}
                <Link href="/account/hotel/rooms" className={`${ui.ghost} mt-3`}>Manage rooms →</Link>
              </div>
              <div className={ui.card}>
                <p className={ui.muted}>Guest rating</p>
                <p className="mt-1 text-2xl font-semibold">{hotel.averageRating !== null && hotel.ratingsCount > 0 ? `${hotel.averageRating.toFixed(1)} / 5` : "Not rated"}</p>
                <p className={ui.muted}>{hotel.ratingsCount} {hotel.ratingsCount === 1 ? "review" : "reviews"}</p>
                <Link href={`/hotels/${hotel._id}/reviews`} className={`${ui.ghost} mt-3`}>Read and reply →</Link>
              </div>
            </section>
            <div className="grid items-start gap-6 lg:grid-cols-2">
              <HotelProfileForm hotel={hotel} cities={places.cities} />
              <div className="flex flex-col gap-6">
                <PhotoManager hotelId={hotel._id} photos={hotel.photos} />
                <PolicyForm hotelId={hotel._id} policy={hotel.policy} />
              </div>
            </div>
          </>
        );
      }}
    </HotelWorkspace>
  );
}
