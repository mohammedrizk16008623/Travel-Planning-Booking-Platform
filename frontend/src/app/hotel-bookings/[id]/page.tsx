import Link from "next/link";
import { Suspense } from "react";

import type { BookingDetail } from "@/features/hotel-bookings/types";
import { Loading } from "@/features/platform/components";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";
import { CancelBooking } from "@/features/hotel-bookings/CancelBooking";
import { HoldStatus } from "@/features/hotel-bookings/HoldStatus";
import { ReviewForm } from "@/features/hotel-bookings/ReviewForm";

type Params = Promise<{ id: string }>;

export default function HotelBookingPage({ params }: { params: Params }) {
  return (
    <main className={ui.page}>
      <Link href="/hotel-bookings" className={`${ui.secondary} mb-6`}>Back to my reservations</Link>
      <Suspense fallback={<Loading />}>
        <Booking params={params} />
      </Suspense>
    </main>
  );
}

async function Booking({ params }: { params: Params }) {
  const { id } = await params;
  await requireUser(`/hotel-bookings/${id}`, ["user"]);

  let booking: BookingDetail;
  try {
    booking = await serverApi<BookingDetail>(`/hotel-bookings/${encodeURIComponent(id)}`);
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className={ui.title}>{booking.hotel.name}</h1>
      <p className={ui.muted}>{booking.hotel.address}</p>
      <p className="font-semibold">{booking.status} {booking.bookingReference}</p>

      {booking.holdExpiresAt && <HoldStatus expiresAt={booking.holdExpiresAt} />}

{booking.status === "Pending Payment" &&
  booking.holdExpiresAt && (
    <Link
      href={`/checkout/hotel/${booking.id}/policies`}
      className={ui.button}
    >
      Continue checkout
    </Link>
  )}


      {booking.confirmedAt && !booking.cancelledAt && (
        <p role="status" className={ui.success}>
          Your reservation is confirmed. Reference: {booking.bookingReference}. A notification was added to your account.
        </p>
      )}

      <section className={ui.card}>
        <h2 className={ui.subtitle}>Your stay</h2>
        <p>Check-in: {booking.checkInDate.slice(0, 10)} {booking.hotel.checkInTime}</p>
        <p>Check-out: {booking.checkOutDate.slice(0, 10)} {booking.hotel.checkOutTime}</p>
        <p className={ui.muted}>Nights: {booking.nights}</p>
      </section>

      <section className={ui.card}>
        <h2 className={ui.subtitle}>Rooms</h2>
        {booking.rooms.map((room) => (
          <div key={room.roomId} className="mt-3">
            <p className="font-semibold">Room {room.roomNumber} ({room.roomType})</p>
            <p className={ui.muted}>
              Adults: {room.adults} · Children: {room.childrenAges.length}
              {room.childrenAges.length > 0 && ` (ages ${room.childrenAges.join(", ")})`}
            </p>
            <p className={ui.muted}>
              {room.pricePerNight} per night · Subtotal {room.subtotal} {booking.currency}
            </p>
          </div>
        ))}
        <p className="mt-4 text-lg font-semibold">Total: {booking.totalPrice} {booking.currency}</p>
      </section>

      {booking.refund && (
        <section className={ui.card}>
          <h2 className={ui.subtitle}>Refund</h2>
          <p>{booking.refund.amount} {booking.currency} ({booking.refund.percentage}%)</p>
          <p className={ui.muted}>Status: {booking.refund.status}</p>
        </section>
      )}
    {booking.canCancel && <CancelBooking bookingId={booking.id} />}
    {booking.status === "Completed" && <ReviewForm bookingId={booking.id} review={booking.review} />}
    </div>
  );
}