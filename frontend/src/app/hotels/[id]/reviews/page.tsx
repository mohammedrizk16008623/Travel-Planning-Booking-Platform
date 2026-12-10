import type { Metadata } from "next";
import { Suspense } from "react";

import { HotelReviews } from "@/features/hotel-bookings/HotelReviews";
import { Loading, PlatformFrame } from "@/features/platform/components";
import type { SearchParams } from "@/features/platform/types";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
import { pageFromQuery } from "@/features/platform/pagination";

export const metadata: Metadata = { title: "Hotel reviews" };

type Params = Promise<{ id: string }>;

export default function ReviewsPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  return (
    <PlatformFrame>
      <main className={ui.page}>
        <h1 className={`${ui.title} mb-6`}>Guest reviews</h1>
        <Suspense fallback={<Loading />}>
          <Content params={params} searchParams={searchParams} />
        </Suspense>
      </main>
    </PlatformFrame>
  );
}

async function Content({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const { id } = await params;
  const page = pageFromQuery((await searchParams).page);
  return <HotelReviews hotelId={id} page={page} />;
}