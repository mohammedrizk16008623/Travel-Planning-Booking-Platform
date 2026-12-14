import { Suspense } from "react";

import { CreateHotelForm } from "@/features/hotels/manage/CreateHotelForm";
import { Loading } from "@/features/hotels/states";
import { loadPlaces } from "@/features/hotels/places";
import { requireUser } from "@/features/platform/server";
import { ui } from "@/features/hotels/ui";

export const metadata = { title: "Create a hotel" };

export default function Page() {
  return <main className={`${ui.page} max-w-3xl`}><Suspense fallback={<Loading />}><NewHotel /></Suspense></main>;
}

async function NewHotel() {
  await requireUser("/admin/hotels/new", ["admin"]);
  const { cities } = await loadPlaces();
  return (
    <>
      <p className={ui.kicker}>Administration</p>
      <h1 className={`${ui.title} mb-2`}>Create a hotel</h1>
      <p className={`${ui.muted} mb-6`}>Add the hotel&apos;s profile. The city must be one of the platform&apos;s supported cities.</p>
      <CreateHotelForm cities={cities} />
    </>
  );
}
