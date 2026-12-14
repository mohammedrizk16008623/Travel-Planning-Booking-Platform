import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { HotelReviews } from "@/features/hotel-bookings/HotelReviews";
import { HotelTabs } from "@/features/hotels/manage/workspace";
import type { HotelDetails, ManagedHotel } from "@/features/hotels/types";
import { ui } from "@/features/hotels/ui";
import { Loading } from "@/features/platform/components";
import { pageFromQuery } from "@/features/platform/pagination";
import { serverApi } from "@/features/platform/server";
import type { SearchParams, User } from "@/features/platform/types";

export const metadata: Metadata = { title: "Hotel reviews" };

type Params = Promise<{ id: string }>;

export default function ReviewsPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <Suspense fallback={<Loading />}>
        <Content params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Content({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { id } = await params;
  const page = pageFromQuery((await searchParams).page);
  const [hotel, me] = await Promise.all([
    serverApi<HotelDetails>(`/hotels/${encodeURIComponent(id)}`).catch(() => null),
    serverApi<User>("/auth/me").catch(() => null),
  ]);
  const managed = me?.role === "hotel_moderator" ? await serverApi<ManagedHotel>("/hotels/mine").catch(() => null) : null;
  const mine = managed?._id === id;
  return (
    <div className="flex flex-col gap-6">
      <header>
        {!mine && <Link href={`/hotels/${id}`} className={`${ui.ghost} mb-6`}>← Back to the hotel</Link>}
        <h1 className={ui.title}>Guest reviews</h1>
        {(hotel ?? managed) && <p className="mt-2 text-navy/75">{(hotel ?? managed)!.name}</p>}
      </header>
      {mine && <HotelTabs active="/reviews" hotelId={id} />}
      <HotelReviews hotelId={id} page={page} canReply={mine} viewer={me} />
    </div>
  );
}
