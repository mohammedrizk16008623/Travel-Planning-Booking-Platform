import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { durationBetween, localClock, localDay, tierWindow } from "../format";
import type { BookedSegment, CancellationTier, PageMeta } from "../types";
import { statusTone, ui } from "../ui";
import "./poster2d.css";

export { ConfirmDialog } from "@/features/itineraries/components/ConfirmDialog";

export function StatusBadge({ status }: { status: string }) {
  return <span className={`${ui.badge} ${statusTone(status)}`}>{status}</span>;
}

/** The booking steps (FLT-22 hold, FLT-19 passengers, FLT-21 summary, PAY-01 payment). */
const STEPS = ["Seats", "Passengers", "Review", "Payment"] as const;

export function Steps({ current }: { current: (typeof STEPS)[number] }) {
  const at = STEPS.indexOf(current);
  return (
    <ol aria-label="Booking steps" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-bold tracking-wide">
      {STEPS.map((step, index) => (
        <li key={step} className="flex items-center gap-2" aria-current={index === at ? "step" : undefined}>
          <span
            className={`grid size-6 place-items-center border-[1.5px] font-display text-xs italic ${
              index < at ? "border-navy bg-navy text-cream-light" : index === at ? "border-magenta text-magenta-deep" : "border-navy/30 text-navy/40"
            }`}
          >
            {index + 1}
          </span>
          <span className={index === at ? "text-navy" : "text-navy/50"}>{step}</span>
          {index < STEPS.length - 1 && <span aria-hidden className="h-px w-5 bg-navy/30 sm:w-8" />}
        </li>
      ))}
    </ol>
  );
}

/** One flight leg styled as a perforated Contrail flight coupon (GEN-06 local times). */
export function SegmentCard({ segment, label, extra }: { segment: BookedSegment; label: string; extra?: ReactNode }) {
  return (
    <article className="coupon">
      <div className="coupon-stub flex flex-col justify-between gap-2">
        <div>
          <p className="text-xs font-bold text-navy/60">{label}</p>
          <p className="mt-1 font-display text-xl font-extrabold italic leading-tight tracking-[-0.03em] text-navy">
            {segment.flightNumber}
          </p>
          <p className="mt-0.5 text-sm font-semibold text-navy/80">{segment.airline.name}</p>
        </div>
        <p className="border-t border-navy/20 pt-2 font-display text-sm font-bold italic text-navy">
          {segment.cabinClass}
        </p>
      </div>
      <div className="p-5">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <Endpoint code={segment.origin.iata} name={segment.origin.city ?? segment.origin.name} day={localDay(segment.departureLocal.date)} clock={localClock(segment.departureLocal)} />
          <div className="flex flex-col items-center gap-1.5 text-center">
            <Image src="/sprites/planes/plane-side.webp" alt="" width={77} height={24} className="h-auto w-12 sm:w-16" />
            <span className="border-t border-dashed border-navy/40 pt-1 text-xs font-semibold tabular-nums text-navy/70">
              {durationBetween(segment.departureTime, segment.arrivalTime)}
            </span>
          </div>
          <Endpoint align="right" code={segment.destination.iata} name={segment.destination.city ?? segment.destination.name} day={localDay(segment.arrivalLocal.date)} clock={localClock(segment.arrivalLocal)} />
        </div>
        {extra}
      </div>
    </article>
  );
}

function Endpoint({ code, name, day, clock, align = "left" }: { code: string; name: string; day: string; clock: string; align?: "left" | "right" }) {
  return (
    <div className={align === "right" ? "text-right" : ""}>
      <p className="font-display text-3xl font-extrabold italic leading-none tracking-[-0.04em] text-navy sm:text-4xl">{code}</p>
      <p className="mt-1 truncate text-xs text-navy/70">{name}</p>
      <p className="mt-2 text-sm font-semibold text-navy">{day}</p>
      <p className="text-xs tabular-nums text-navy/70">{clock}</p>
    </div>
  );
}

/** FLT-09 tiers as the booking snapshot keeps them (in hours), highest first, with visual bars. */
export function TierTable({ tiers }: { tiers: CancellationTier[] }) {
  if (tiers.length === 0) return <p className={ui.muted}>The airline has no refund tiers: a cancellation is not refunded.</p>;
  const lowest = tiers[tiers.length - 1].hoursBeforeDeparture;
  return (
    <table className={ui.table}>
      <thead>
        <tr>
          <th className="border-b-[1.5px] border-navy px-2 py-2 text-xs font-bold text-navy/70">Cancelled</th>
          <th className="border-b-[1.5px] border-navy px-2 py-2 text-right text-xs font-bold text-navy/70">Refund</th>
        </tr>
      </thead>
      <tbody>
        {tiers.map((tier, index) => (
          <tr key={tier.hoursBeforeDeparture}>
            <td className="border-b border-navy/15 px-2 py-2.5 align-middle text-sm text-navy">
              <p>{tierWindow(tier.hoursBeforeDeparture, tiers[index - 1]?.hoursBeforeDeparture)}</p>
              <div className="mt-1.5 h-1.5 w-full border border-navy/40 bg-cream" aria-hidden>
                <div
                  className={tier.refundPercentage >= 75 ? "h-full bg-navy" : "h-full bg-magenta"}
                  style={{ width: `${tier.refundPercentage}%` }}
                />
              </div>
            </td>
            <td className="border-b border-navy/15 px-2 py-2.5 text-right align-middle font-display text-base font-extrabold italic tabular-nums text-navy">
              {tier.refundPercentage}%
            </td>
          </tr>
        ))}
        {lowest > 0 && (
          <tr>
            <td className="border-b border-navy/15 px-2 py-2.5 align-middle text-sm text-navy/70">
              <p>{tierWindow(0, lowest)}</p>
              <div className="mt-1.5 h-1.5 w-full border border-navy/30 bg-cream" aria-hidden />
            </td>
            <td className="border-b border-navy/15 px-2 py-2.5 text-right align-middle font-display text-base font-extrabold italic tabular-nums text-navy/60">
              0%
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

export function Pager({ meta, href, label }: { meta: PageMeta; href: (page: number) => string; label: string }) {
  if (meta.totalPages <= 1) return null;
  return (
    <nav aria-label={label} className="flex items-center justify-between gap-4 border-t-[1.5px] border-navy/20 pt-4">
      {meta.page > 1 ? <Link className={ui.secondary} href={href(meta.page - 1)}>Previous</Link> : <span />}
      <span className="text-sm font-semibold tabular-nums text-navy/75">
        Page {meta.page} of {meta.totalPages}
      </span>
      {meta.page < meta.totalPages ? <Link className={ui.secondary} href={href(meta.page + 1)}>Next</Link> : <span />}
    </nav>
  );
}

/** An empty state with the home page's suitcase. */
export function Empty({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center sm:p-8">
      <Image src="/art/spot-suitcase.webp" alt="" width={88} height={81} className="shrink-0" />
      <div className="space-y-3">
        <h2 className={ui.subtitle}>{title}</h2>
        {children}
      </div>
    </section>
  );
}

export function ErrorNote({ message, back }: { message: string; back?: { href: string; label: string } }) {
  return (
    <div className="space-y-5">
      {back && <Link href={back.href} className={ui.ghost}>{back.label}</Link>}
      <p role="alert" className={ui.error}>{message}</p>
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-4" aria-label={label}>
      <div className="h-10 w-2/3 animate-pulse bg-navy/10" />
      <div className="h-40 animate-pulse border-[1.5px] border-navy/15 bg-cream-light" />
      <div className="h-24 animate-pulse border-[1.5px] border-navy/15 bg-cream-light" />
      <span className="sr-only">{label}</span>
    </div>
  );
}
