import "@/features/flight-bookings/components/motion.css";

import type { FlightStatus } from "./types";

/** FLT-05, FLT-06: the flight's status as an ink stamp, with what it means */
export function FlightStatusNotice({ status, context }: { status: FlightStatus; context: "public" | "moderator" }) {
  const scheduled = status === "Scheduled";
  const explanation = scheduled
    ? context === "public" ? "This flight is open for booking." : "You can edit this flight while it stays scheduled."
    : status === "Departed" ? "This flight has departed and can no longer be booked or edited." : "This flight was cancelled and can no longer be booked or edited.";
  return <div role="status" className="flex items-center gap-4">
    <span className={`stamp shrink-0 ${scheduled ? "text-navy" : "text-magenta-deep"}`}>{status}</span>
    <p className="text-sm leading-5 text-navy/75">{explanation}</p>
  </div>;
}
