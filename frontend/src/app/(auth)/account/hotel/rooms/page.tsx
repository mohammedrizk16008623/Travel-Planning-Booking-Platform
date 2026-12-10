import { Suspense } from "react";

import { AddRoomForm, RoomsList } from "@/features/hotels/manage/RoomsManager";
import { HotelWorkspace } from "@/features/hotels/manage/workspace";
import { Loading } from "@/features/platform/components";
import { ui } from "@/features/platform/ui";

export const metadata = { title: "Rooms and dates" };

export default function Page() {
  return <main className={ui.page}><Suspense fallback={<Loading />}><Rooms /></Suspense></main>;
}

async function Rooms() {
  return (
    <HotelWorkspace tab="/rooms" title="Add rooms, change their details and choose when they can be booked.">
      {(hotel) => (
        <>
          <AddRoomForm hotelId={hotel._id} currency={hotel.currency} />
          <section aria-labelledby="rooms-title" className="flex flex-col gap-4">
            <h2 id="rooms-title" className={ui.subtitle}>Your rooms ({hotel.rooms.length})</h2>
            <RoomsList hotelId={hotel._id} rooms={hotel.rooms} currency={hotel.currency} />
          </section>
        </>
      )}
    </HotelWorkspace>
  );
}
