import Link from "next/link";
import { Suspense } from "react";

import type { BookingDetail } from "@/features/hotel-bookings/types";
import { Loading } from "@/features/platform/components";
import { errorMessage } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import { nights, people, StatusBadge } from "@/features/hotel-bookings/parts";
import { money, shortDate } from "@/features/hotels/format";
import { ui } from "@/features/hotels/ui";
import { CancelBooking } from "@/features/hotel-bookings/CancelBooking";
import { HoldStatus } from "@/features/hotel-bookings/HoldStatus";
import { ReviewForm } from "@/features/hotel-bookings/ReviewForm";
import { RefundStatus } from "@/features/refunds/RefundStatus";

type Params = Promise<{ id: string }>;

export const metadata = { title: "Hotel reservation" };

export default function HotelBookingPage({ params }: { params: Params }) {
  return (
    <main className={ui.page}>
      <Link href="/hotel-bookings" className={`${ui.ghost} mb-6`}>← My reservations</Link>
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

  const currency = booking.currency ?? "EGP";

  return (
    <div className="flex flex-col gap-6">
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className={ui.title}>{booking.hotel.name}</h1>
          <StatusBadge status={booking.status} />
        </div>
        <p className="mt-2 text-navy/75">{booking.hotel.address}</p>
      </header>

      {booking.status === "Confirmed" && (
        <p role="status" className={ui.success}>
          Your reservation is confirmed. Reference: <strong>{booking.bookingReference}</strong>. A notification was added to your account.
        </p>
      )}
      {booking.status === "Pending Payment" && booking.holdExpiresAt && (
        <div className="flex flex-col items-start gap-4">
          <HoldStatus expiresAt={booking.holdExpiresAt} />
          <Link href={`/checkout/hotel/${booking.id}/policies`} className={ui.primary}><span>Continue to payment</span></Link>
        </div>
      )}
      {booking.status === "Expired" && (
        <p role="status" className={ui.note}>
          The 10-minute hold ran out before payment, so these rooms were released and nothing was charged.{" "}
          <Link className={ui.link} href={`/hotels/${booking.hotel.id}`}>Book this hotel again</Link>
        </p>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
        <section className={ui.card}>
          <h2 className={ui.subtitle}>Rooms</h2>
          <ul className="mt-3 divide-y divide-navy/15">
            {booking.rooms.map((room) => (
              <li key={room.roomId} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3">
                <div>
                  <p className="font-semibold">{room.roomType} room {room.roomNumber}</p>
                  <p className={ui.muted}>
                    {people(room.adults, room.childrenAges.length)}
                    {room.childrenAges.length > 0 && ` (aged ${room.childrenAges.join(", ")})`}
                  </p>
                </div>
                <div className="sm:text-right">
                  <p className="font-semibold">{money(room.subtotal, currency)}</p>
                  <p className={ui.muted}>{money(room.pricePerNight, currency)} per night</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-1 flex items-baseline justify-between gap-4 border-t-[1.5px] border-navy pt-4">
            <span className="font-semibold">Total for {nights(booking.nights)}</span>
            <span className="font-display text-2xl font-extrabold italic tracking-[-0.03em]">{money(booking.totalPrice, currency)}</span>
          </p>
        </section>

        <section className={ui.card}>
          <h2 className={ui.subtitle}>Your stay</h2>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            <dt className="text-navy/70">Check-in</dt>
            <dd className="font-semibold">{shortDate(booking.checkInDate)}{booking.hotel.checkInTime && `, from ${booking.hotel.checkInTime}`}</dd>
            <dt className="text-navy/70">Check-out</dt>
            <dd className="font-semibold">{shortDate(booking.checkOutDate)}{booking.hotel.checkOutTime && `, until ${booking.hotel.checkOutTime}`}</dd>
            <dt className="text-navy/70">Guests</dt>
            <dd className="font-semibold">{people(booking.guests.adults, booking.guests.children)}</dd>
            {booking.bookingReference && <>
              <dt className="text-navy/70">Reference</dt>
              <dd className="break-all font-semibold">{booking.bookingReference}</dd>
            </>}
          </dl>
          {booking.canCancel && <div className="mt-5 border-t border-navy/15 pt-5"><CancelBooking bookingId={booking.id} /></div>}
        </section>
      </div>

      {booking.refund && (
        <RefundStatus
          bookingType="hotel"
          bookingId={booking.id}
          bookingReference={booking.bookingReference}
          summary={booking.refund}
          currency={booking.currency}
        />
      )}
      {booking.status === "Completed" && <ReviewForm bookingId={booking.id} review={booking.review} />}
    </div>
  );
}
