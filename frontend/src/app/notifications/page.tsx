import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import "@/features/flight-bookings/components/motion.css";
import "@/features/flight-bookings/components/poster2d.css";
import { ui } from "@/features/itineraries/ui";
import { NotificationList } from "@/features/notifications/NotificationList";
import type { NotificationPage } from "@/features/notifications/types";
import { errorMessage } from "@/features/platform/errors";
import { pageFromQuery } from "@/features/platform/pagination";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";
import { PageLoading } from "@/components/site/PageLoading";

export const metadata = { title: "Notifications" };

/** GEN-01: in-app notifications, newest first, 10 per page (GEN-05). */
export default function NotificationsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-8 sm:py-12">
      <Suspense fallback={<PageLoading label="Loading notifications…" />}>
        <Notifications searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Notifications({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const unread = params.unread === "true";
  const page = pageFromQuery(params.page);
  const query = `?page=${page}${unread ? "&unread=true" : ""}`;
  await requireUser(`/notifications${query}`);

  let data: NotificationPage;
  try {
    data = await serverApi<NotificationPage>(`/notifications${query}`);
  } catch (error) {
    return (
      <p role="alert" className={ui.error}>
        {errorMessage(error)}
      </p>
    );
  }

  const href = (p: number) => `/notifications?page=${p}${unread ? "&unread=true" : ""}`;
  return (
    <div className="space-y-8">
      <header className="dispatch-tray ribbon-pause rise-in">
        <div aria-hidden className="ribbon-airmail border-b-[1.5px] border-navy" />
        <div className="grid items-center gap-6 p-5 sm:grid-cols-[minmax(0,1fr)_13rem] sm:p-7">
          <div className="space-y-2.5">
            <h1 className="font-display text-4xl font-extrabold italic leading-none tracking-[-0.04em] text-navy sm:text-5xl">
              {unread ? "Unread mail" : "Notifications"}
            </h1>
            <p className="max-w-[50ch] text-base leading-6 text-navy/75">
              Confirmations, cancellations, refunds, and schedule changes delivered as they happen.
            </p>
          </div>
          <Image
            src="/art/flights/airmail.webp"
            alt=""
            width={720}
            height={540}
            priority
            className="float-y hidden h-auto w-full sm:block"
            style={{ ["--tilt" as string]: "0deg" }}
          />
        </div>
        <div className="flex flex-wrap items-end justify-between gap-3 border-t-[1.5px] border-navy/20 bg-cream px-4 pt-3 sm:px-6">
          <nav aria-label="Filter notifications" className="gate-tabs">
            <Link href="/notifications" aria-current={!unread ? "page" : undefined} className="gate-tab">
              <span>All updates</span>
              {!unread && <span className="gate-tab-count">{data.total}</span>}
            </Link>
            <Link href="/notifications?unread=true" aria-current={unread ? "page" : undefined} className="gate-tab">
              <span>Unread</span>
              <span className="gate-tab-count">{data.unreadCount}</span>
            </Link>
          </nav>
        </div>
      </header>

      {data.items.length === 0 ? (
        <section className="panel flex flex-col items-start gap-5 p-6 sm:flex-row sm:items-center sm:p-8">
          <Image src="/art/flights/airmail.webp" alt="" width={720} height={540} className="h-auto w-36 shrink-0 sm:w-44" />
          <div className="space-y-2.5">
            <h2 className={ui.subtitle}>{unread ? "Nothing unread" : "No notifications yet"}</h2>
            <p className={ui.muted}>
              {unread
                ? "Every update in your inbox has been read."
                : "When you book, cancel, or receive a refund, it lands in this tray."}
            </p>
            {unread && (
              <Link href="/notifications" className={ui.ghost}>
                See all notifications
              </Link>
            )}
          </div>
        </section>
      ) : (
        <NotificationList items={data.items} unreadCount={data.unreadCount} />
      )}

      {data.totalPages > 1 && (
        <nav aria-label="Notification pages" className="flex items-center justify-between gap-4 border-t-[1.5px] border-navy/20 pt-4">
          {page > 1 ? <Link className={ui.secondary} href={href(page - 1)}>Previous</Link> : <span />}
          <span className="text-sm font-semibold tabular-nums text-navy/75">
            Page {data.page} of {data.totalPages}
          </span>
          {page < data.totalPages ? <Link className={ui.secondary} href={href(page + 1)}>Next</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
