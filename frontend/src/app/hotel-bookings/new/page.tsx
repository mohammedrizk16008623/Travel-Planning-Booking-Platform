import Link from "next/link";
import { Suspense } from "react";

import { BookingForm } from "@/features/hotel-bookings/BookingForm";
import type { HotelForBooking } from "@/features/hotel-bookings/types";
import { Loading } from "@/features/platform/components";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

export default function NewBookingPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className={ui.page}>
      <h1 className={`${ui.title} mb-6`}>Review your booking</h1>
      <Suspense fallback={<Loading />}>
        <NewBooking searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

function Problem({ message }: { message: string }) {
  return (
    <div>
      <p role="alert" className={ui.error}>{message}</p>
      <Link href="/hotels" className={`${ui.button} mt-4`}>Search hotels</Link>
    </div>
  );
}

async function NewBooking({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const hotelId = String(params.hotelId ?? "");
  const checkIn = String(params.checkIn ?? "");
  const checkOut = String(params.checkOut ?? "");
  const roomIds = [...new Set(String(params.roomIds ?? "").split(",").filter(Boolean))];

  const query = new URLSearchParams({ hotelId, checkIn, checkOut, roomIds: roomIds.join(",") });
  await requireUser(`/hotel-bookings/new?${query}`, ["user"]);

  if (!hotelId || !checkIn || !checkOut || roomIds.length === 0) {
    return <Problem message="Choose a hotel, dates and at least one room first." />;
  }

  const load = (page: number) =>
    serverApi<HotelForBooking>(
      `/hotels/${encodeURIComponent(hotelId)}?${new URLSearchParams({ checkIn, checkOut, page: String(page) })}`,
    );

  let hotel: HotelForBooking;
  let rooms;
  try {
    hotel = await load(1);
    rooms = hotel.availableRooms ?? [];
    // Rooms come 10 per page, so read the other pages too.
    for (let page = 2; page <= (hotel.availableRoomsPagination?.totalPages ?? 1); page++) {
      rooms = rooms.concat((await load(page)).availableRooms ?? []);
    }
  } catch (error) {
    return <Problem message={errorMessage(error)} />;
  }

  const selected = rooms.filter((room) => roomIds.includes(room.roomId));
  if (selected.length !== roomIds.length) {
    return <Problem message="One or more of these rooms is no longer available for your dates." />;
  }

  const policy = hotel.policy;
  if (!policy?.updatedAt) {
    return <Problem message="This hotel has not published its policy yet." />;
  }

  return (
    <div className="flex flex-col gap-4">
      <section className={ui.card}>
        <h2 className={ui.subtitle}>{hotel.name}</h2>
        <p className={ui.muted}>{hotel.address}</p>
        <p>{checkIn} to {checkOut}</p>
      </section>

      <section className={ui.card}>
        <h2 className={ui.subtitle}>Hotel policy</h2>
        <p>Check-in: {policy.checkInTime} · Check-out: {policy.checkOutTime}</p>
        {policy.cancellationTiers?.length ? (
          <ul className="mt-2 list-disc pl-5">
            {policy.cancellationTiers.map((tier) => (
              <li key={tier.daysBeforeCheckIn}>
                Cancel {tier.daysBeforeCheckIn} or more days before check-in: {tier.refundPercentage}% refund
              </li>
            ))}
          </ul>
        ) : (
          <p>Cancellations are not refunded.</p>
        )}
      </section>

      <BookingForm
        hotelId={hotelId}
        checkIn={checkIn}
        checkOut={checkOut}
        currency={hotel.currency}
        policyUpdatedAt={policy.updatedAt}
        rooms={selected}
      />
    </div>
  );
}