import "@/features/flight-bookings/components/motion.css";
import "@/features/flight-bookings/components/poster2d.css";

import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { flightUi as ui } from "./ui";

/** The head of an airline moderator page: a way back to the workspace and a ticket header on the tarmac ribbon */
export function AirlineDesk({ eyebrow, title, note, art = "/art/flights/tower.webp", aside, back = { href: "/account/airline", label: "Back to flights" } }: {
  eyebrow: string;
  title: ReactNode;
  note?: ReactNode;
  art?: string;
  aside?: ReactNode;
  back?: { href: string; label: string };
}) {
  return <div className="space-y-6">
    <Link href={back.href} className="btn-slant-ghost text-sm">{back.label}</Link>
    <header className="dossier-sheet ribbon-pause rise-in">
      <div aria-hidden className="ribbon-tarmac border-b-[1.5px] border-navy" />
      <div className="flex flex-wrap items-end justify-between gap-5 p-5 sm:p-7">
        <div className="min-w-0 space-y-2">
          <p className={ui.eyebrow}>{eyebrow}</p>
          <h1 className="font-display text-3xl font-extrabold italic leading-none tracking-[-0.04em] text-navy sm:text-5xl">{title}</h1>
          {note && <div className="text-sm leading-6 text-navy/75">{note}</div>}
        </div>
        {aside ?? <Image src={art} alt="" width={160} height={160} className="hidden h-16 w-auto shrink-0 object-contain sm:block" />}
      </div>
    </header>
  </div>;
}
