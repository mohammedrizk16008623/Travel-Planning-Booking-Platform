import Link from "next/link";
import { ui } from "@/features/platform/ui";
import { formatDate } from "./query";
import type { AdminBooking } from "./types";

function money(booking: AdminBooking): string {
  if (!Number.isFinite(booking.amount)) return "Amount unavailable";
  if (!booking.currency) return `${booking.amount.toFixed(2)} (currency unavailable)`;
  try { return new Intl.NumberFormat("en-GB", { style: "currency", currency: booking.currency }).format(booking.amount); }
  catch { return `${booking.amount.toFixed(2)} ${booking.currency}`; }
}

function BookingTime({ booking, end = false }: { booking: AdminBooking; end?: boolean }) {
  const value = end ? booking.endDate : booking.startDate;
  if (booking.type === "hotel") return <time dateTime={value}>{formatDate(value)}</time>;
  const local = end ? booking.arrivalLocal : booking.departureLocal;
  if (local) return <><time dateTime={value}>{local.date} · {local.time}</time><p className={ui.muted}>{local.timeZone} (UTC{local.utcOffset})</p></>;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? <>Time unavailable</> : <><time dateTime={value}>{date.toISOString().slice(0, 16).replace("T", " · ")}</time><p className={ui.muted}>UTC · airport time zone unavailable</p></>;
}

export function BookingsTable({ bookings }: { bookings: AdminBooking[] }) {
  return <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
    <table className={ui.table}>
      <caption className="sr-only">All flight and hotel bookings, newest bookings first</caption>
      <thead><tr>{["Booking", "Departure / check-in", "Arrival / check-out", "Total", "Status", "Details"].map((label) => <th key={label} className={ui.th} scope="col">{label}</th>)}</tr></thead>
      <tbody>{bookings.map((booking) => <tr key={`${booking.type}:${booking.id}`} className="border-t border-slate-100">
        <td className={ui.td}><p className="font-medium">{booking.reference ?? "Reference not issued"}</p><p className={ui.muted}>{booking.type === "flight" ? "Flight" : "Hotel"}{booking.providerName ? ` · ${booking.providerName}` : ""}</p><p className={`${ui.muted} mt-1`}>Booked {formatDate(booking.createdAt)}</p></td>
        <td className={`${ui.td} min-w-48`}><BookingTime booking={booking} /></td>
        <td className={`${ui.td} min-w-48`}><BookingTime booking={booking} end /></td>
        <td className={`${ui.td} whitespace-nowrap font-medium`}>{money(booking)}</td>
        <td className={ui.td}><span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium">{booking.status}</span></td>
        <td className={ui.td}><details className="min-w-48 text-sm"><summary className="cursor-pointer font-medium text-blue-700">Inspect booking</summary><dl className="mt-3 space-y-2 break-all"><div><dt className={ui.muted}>Booking ID</dt><dd className="font-mono">{booking.id}</dd></div><div><dt className={ui.muted}>Traveller ID</dt><dd className="font-mono">{booking.userId}</dd></div><div><dt className={ui.muted}>Provider ID</dt><dd className="font-mono">{booking.providerId ?? "Unavailable"}</dd></div></dl>{booking.providerId && <Link className="mt-3 inline-block text-blue-700 underline" href={`/admin/providers?${new URLSearchParams({ type: booking.type === "flight" ? "airline" : "hotel", id: booking.providerId })}`} prefetch={false}>Manage provider availability</Link>}</details></td>
      </tr>)}</tbody>
    </table>
  </div>;
}
