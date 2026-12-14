import Link from "next/link";
import "@/features/platform/stack-table.css";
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
        <time dateTime={value}>{formatDate(local.date)}, {local.time}</time>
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
      <table className={`${ui.table} stack-table`}>
        <caption className="sr-only">Flight and hotel bookings</caption>
        <thead>
          <tr>
            {["Booking", "Traveller", "Provider", "From", "To", "Total", "Status"].map((label) => (
              <th key={label} className={ui.th} scope="col">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {bookings.map((booking) => (
            <tr key={`${booking.type}:${booking.id}`}>
              <td className={ui.td} data-label="">
                <p className="font-semibold">{booking.reference ?? "No reference yet"}</p>
                <p className={ui.muted}>
                  {booking.type === "flight" ? "Flight" : "Hotel"}, booked {formatDate(booking.createdAt)}
                </p>
              </td>
              <td className={ui.td} data-label="Traveller">
                <div className="min-w-0">
                  <p>{booking.userName ?? "Unknown account"}</p>
                  {booking.userEmail && (
                    <Link className={`${ui.muted} break-all underline decoration-navy/30 underline-offset-2 hover:decoration-magenta`}
                      href={`/admin/accounts?${new URLSearchParams({ search: booking.userEmail })}`} prefetch={false}>
                      {booking.userEmail}
                    </Link>
                  )}
                </div>
              </td>
              <td className={ui.td} data-label="Provider">
                {booking.providerName ? (
                  <Link className="underline decoration-navy/30 underline-offset-2 hover:decoration-magenta"
                    href={`/admin/providers?${new URLSearchParams({ search: booking.providerName })}`} prefetch={false}>
                    {booking.providerName}
                  </Link>
                ) : "Unavailable"}
              </td>
              <td className={ui.td} data-label="From"><div><BookingTime booking={booking} /></div></td>
              <td className={ui.td} data-label="To"><div><BookingTime booking={booking} end /></div></td>
              <td className={`${ui.td} whitespace-nowrap`} data-label="Total">{money(booking)}</td>
              <td className={`${ui.td} whitespace-nowrap`} data-label="Status">{booking.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}