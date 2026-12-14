import "server-only";

import type { BookingType } from "@/features/booking-policies/types";
import { money as flightMoney, localDay } from "@/features/flight-bookings/format";
import type { FlightBookingDetail } from "@/features/flight-bookings/types";
import { nights, people } from "@/features/hotel-bookings/parts";
import type { BookingDetail } from "@/features/hotel-bookings/types";
import { money, shortDate } from "@/features/hotels/format";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
import { serverApi } from "@/features/platform/server";

type Summary = { title: string; line: string; items: { label: string; detail?: string; amount?: string }[]; total: string };

async function load(type: BookingType, id: string): Promise<Summary> {
  if (type === "hotel") {
    const booking = await serverApi<BookingDetail>(`/hotel-bookings/${id}`);
    const currency = booking.currency ?? "EGP";
    return {
      title: booking.hotel.name,
      line: `${shortDate(booking.checkInDate)} to ${shortDate(booking.checkOutDate)}, ${nights(booking.nights)}`,
      items: booking.rooms.map((room) => ({
        label: `${room.roomType} room ${room.roomNumber}`,
        detail: people(room.adults, room.childrenAges.length),
        amount: money(room.subtotal, currency),
      })),
      total: money(booking.totalPrice, currency),
    };
  }
  const booking = await serverApi<FlightBookingDetail>(`/flight-bookings/${id}`);
  const count = booking.passengers.length;
  return {
    title: booking.segments.map((leg) => `${leg.origin.iata} to ${leg.destination.iata}`).join(", "),
    line: `${count} ${count === 1 ? "passenger" : "passengers"}`,
    items: booking.segments.map((leg) => ({ label: `${leg.flightNumber}, ${leg.cabinClass}`, detail: `${localDay(leg.departureLocal.date)}, ${leg.departureLocal.time}` })),
    total: flightMoney(booking.price.totalPrice, booking.price.currency),
  };
}

/** PAY-01: what the card is paying for, beside the card form. */
export async function CheckoutSummary({ bookingType, bookingId }: { bookingType: BookingType; bookingId: string }) {
  const summary = await load(bookingType, bookingId).catch(() => null);
  if (!summary) return null;
  return (
    <aside aria-label="What you are paying for" className={`${ui.card} bg-cream`}>
      <h2 className={ui.subtitle}>{summary.title}</h2>
      <p className={`${ui.muted} mt-1`}>{summary.line}</p>
      <ul className="mt-4 divide-y divide-navy/15 border-y border-navy/15 text-sm">
        {summary.items.map((item, index) => (
          <li key={index} className="flex items-baseline justify-between gap-4 py-3">
            <span>
              <span className="block font-semibold">{item.label}</span>
              {item.detail && <span className="text-navy/70">{item.detail}</span>}
            </span>
            {item.amount && <span className="whitespace-nowrap font-semibold">{item.amount}</span>}
          </li>
        ))}
      </ul>
      <p className="mt-4 flex items-baseline justify-between gap-4">
        <span className="font-semibold">Total</span>
        <span className="font-display text-2xl font-extrabold italic tracking-[-0.03em]">{summary.total}</span>
      </p>
    </aside>
  );
}
