import type { FlightStatus } from "./types";
import { flightUi as ui } from "./ui";

export function FlightStatusNotice({ status, context }: { status: FlightStatus; context: "public" | "moderator" }) {
  const scheduled = status === "Scheduled";
  const explanation = scheduled
    ? context === "public" ? "This flight is currently available to book." : "This flight can be edited while it remains scheduled."
    : status === "Departed" ? "This flight has departed and can no longer be booked or edited." : "This flight was cancelled and can no longer be booked or edited.";
  return <div className={scheduled ? ui.success : ui.error}>
    <p className="font-display font-extrabold uppercase italic tracking-wide">{status}</p>
    <p className="mt-1 font-normal">{explanation}</p>
  </div>;
}
