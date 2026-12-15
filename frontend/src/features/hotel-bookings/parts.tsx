import { ui } from "@/features/hotels/ui";

/** A reservation's status as a small stamp, coloured by what it means. */
export function StatusBadge({ status }: { status: string }) {
  const tone = status === "Confirmed"
    ? "border-navy bg-navy text-cream-light"
    : status === "Pending Payment"
      ? "border-magenta bg-magenta/10 text-magenta-deep"
      : status === "Completed"
        ? "border-navy bg-cream text-navy"
        : "border-navy/40 text-navy/70";
  return <span className={`${ui.badge} ${tone}`}>{status}</span>;
}

export const people = (adults: number, children: number) =>
  [`${adults} ${adults === 1 ? "adult" : "adults"}`, children ? `${children} ${children === 1 ? "child" : "children"}` : ""]
    .filter(Boolean)
    .join(", ");

export const nights = (count: number) => `${count} ${count === 1 ? "night" : "nights"}`;
