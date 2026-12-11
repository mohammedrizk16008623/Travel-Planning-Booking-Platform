import Image from "next/image";
import Link from "next/link";
import { Suspense } from "react";

import "@/features/flight-bookings/components/motion.css";
import { ui } from "@/features/itineraries/ui";
import { NotificationList } from "@/features/notifications/NotificationList";
import type { NotificationPage } from "@/features/notifications/types";
import { errorMessage } from "@/features/platform/errors";
import { pageFromQuery } from "@/features/platform/pagination";
import { requireUser, serverApi } from "@/features/platform/server";
import type { SearchParams } from "@/features/platform/types";

export const metadata = { title: "Notifications" };

/** GEN-01: in-app notifications, newest first, 10 per page (GEN-05). */
export default function NotificationsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-8 sm:py-12">
      <Suspense fallback={<p role="status" className={ui.muted}>Loading notifications…</p>}>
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
      <header className="rise-in grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
        <div className="space-y-3">
          <p className={ui.label}>Your updates</p>
          <h1 className={ui.title}>{unread ? "Unread notifications" : "Notifications"}</h1>
          <p className={ui.muted}>Confirmations, cancellations, refunds and schedule changes, delivered as they happen.</p>
        </div>
        <Image src="/art/flights/airmail.webp" alt="" width={720} height={540} priority className="float-y hidden h-auto w-full sm:block" style={{ ["--tilt" as string]: "0deg" }} />
      </header>

      {data.items.length === 0 ? (
        <section className="panel flex flex-col items-start gap-4 p-6 sm:flex-row sm:items-center">
          <Image src="/art/flights/airmail.webp" alt="" width={720} height={540} className="h-auto w-36 sm:w-44" />
          <div className="space-y-2">
            <h2 className={ui.subtitle}>{unread ? "Nothing unread" : "No notifications yet"}</h2>
            <p className={ui.muted}>When you book, cancel or get a refund, it shows up here.</p>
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
        <nav aria-label="Notification pages" className="flex items-center justify-between gap-4">
          {page > 1 ? <Link className={ui.secondary} href={href(page - 1)}>Previous</Link> : <span />}
          <span className="text-sm text-navy/70">
            Page {data.page} of {data.totalPages}
          </span>
          {page < data.totalPages ? <Link className={ui.secondary} href={href(page + 1)}>Next</Link> : <span />}
        </nav>
      )}
    </div>
  );
}
