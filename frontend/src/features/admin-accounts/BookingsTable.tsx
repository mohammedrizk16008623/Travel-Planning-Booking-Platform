import Link from "next/link";
import { formatDate } from "./query";
import type { AdminBooking } from "./types";
import { ui } from "./ui";

function money({ amount, currency }: AdminBooking): string {
  if (!Number.isFinite(amount)) return "Amount unavailable";
  if (!currency) return `${amount.toFixed(2)} (currency unavailable)`;

  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function BookingTime({ booking, end = false }: { booking: AdminBooking; end?: boolean }) {
  const value = end ? booking.endDate : booking.startDate;
  if (booking.type === "hotel") return <time dateTime={value}>{formatDate(value)}</time>;

  const local = end ? booking.arrivalLocal : booking.departureLocal;
  if (local) {
    return (
      <>
        <time dateTime={value}>{local.date} · {local.time}</time>
        <p className={ui.muted}>{local.timeZone} (UTC{local.utcOffset})</p>
      </>
    );
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return <>Time unavailable</>;

  return <time dateTime={value}>{date.toISOString().slice(0, 16).replace("T", " · ")} UTC</time>;
}

export function BookingsTable({ bookings }: { bookings: AdminBooking[] }) {
  return (
    <div className="min-w-0 overflow-x-auto border border-navy/20 bg-cream-light">
      <table className={ui.table}>
        <caption className="sr-only">Flight and hotel bookings</caption>
        <thead>
          <tr>
            {["Booking", "Departure / check-in", "Arrival / check-out", "Total", "Status", "Details"].map((label) => (
              <th key={label} className={ui.th} scope="col">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {bookings.map((booking) => (
            <tr key={`${booking.type}:${booking.id}`}>
              <td className={ui.td}>
                <p className="font-medium">{booking.reference ?? "Reference not issued"}</p>
                <p className={ui.muted}>
                  {booking.type === "flight" ? "Flight" : "Hotel"}
                  {booking.providerName && ` · ${booking.providerName}`}
                </p>
                <p className={ui.muted}>Booked {formatDate(booking.createdAt)}</p>
              </td>
              <td className={`${ui.td} min-w-40`}><BookingTime booking={booking} /></td>
              <td className={`${ui.td} min-w-40`}><BookingTime booking={booking} end /></td>
              <td className={`${ui.td} whitespace-nowrap`}>{money(booking)}</td>
              <td className={`${ui.td} whitespace-nowrap`}>{booking.status}</td>
              <td className={ui.td}>
                <details className="min-w-40 text-sm">
                  <summary className="cursor-pointer font-medium">Inspect booking</summary>
                  <dl className="mt-3 space-y-2 break-all">
                    <div><dt className={ui.muted}>Booking ID</dt><dd>{booking.id}</dd></div>
                    <div><dt className={ui.muted}>Traveller ID</dt><dd>{booking.userId}</dd></div>
                    <div><dt className={ui.muted}>Provider ID</dt><dd>{booking.providerId ?? "Unavailable"}</dd></div>
                  </dl>
                  {booking.providerId && (
                    <Link
                      className="mt-3 inline-block underline"
                      href={`/admin/providers?${new URLSearchParams({
                        type: booking.type === "flight" ? "airline" : "hotel",
                        id: booking.providerId,
                      })}`}
                      prefetch={false}
                    >
                      Manage provider availability
                    </Link>
                  )}
                </details>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}