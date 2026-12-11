"use client";

import "@/features/flight-bookings/components/motion.css";
import "@/features/flight-bookings/components/poster2d.css";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useState, useTransition } from "react";

import { ConfirmDialog } from "@/features/itineraries/components/ConfirmDialog";
import { ui } from "@/features/itineraries/ui";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import {
  notificationLink,
  notificationTopic,
  type AppNotification,
} from "./types";

const WHEN = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
});

/** Tells the navbar's bell to count again. */
const changed = () => window.dispatchEvent(new Event("notifications:changed"));

/**
 * GEN-01: mark one read (PATCH /api/notifications/:id/read), mark all read
 * (PATCH /api/notifications/read-all), and delete one after confirming
 * (DELETE /api/notifications/:id, GEN-03). Opening a notification's booking
 * marks it read first. Each change shows at once and is undone with an error
 * if the backend refuses it.
 */
export function NotificationList({
  items,
  unreadCount,
}: {
  items: AppNotification[];
  unreadCount: number;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<AppNotification | null>(null);
  const [, startTransition] = useTransition();
  // The list as it will be once the backend has the change; React drops it
  // for the refreshed list, or for the old one if the change failed
  const [shown, apply] = useOptimistic(items, (list, change: Change) =>
    change.kind === "remove"
      ? list.filter((n) => n.id !== change.id)
      : list.map((n) => (change.kind === "all" || n.id === change.id ? { ...n, read: true } : n)),
  );
  // "Mark all read" also reads the other pages, which this list does not hold
  const [allRead, markAllShown] = useOptimistic(false, () => true);
  // unreadCount covers every page; take off the ones read or removed here
  const unread = allRead ? 0 : Math.max(0, unreadCount - (items.filter((n) => !n.read).length - shown.filter((n) => !n.read).length));

  function act(change: Change, work: () => Promise<unknown>) {
    setError(null);
    startTransition(async () => {
      apply(change);
      if (change.kind === "all") markAllShown(undefined);
      try {
        await work();
        changed();
        router.refresh();
      } catch (cause) {
        setError(errorMessage(cause));
      }
    });
  }

  function remove() {
    if (!removing) return;
    const { id } = removing;
    setRemoving(null);
    act({ kind: "remove", id }, () => api(`/notifications/${encodeURIComponent(id)}`, { method: "DELETE" }));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold tabular-nums text-navy">
          {unread ? `${unread} unread in your tray` : "All caught up"}
        </p>
        <button
          type="button"
          className={ui.secondary}
          disabled={unread === 0}
          onClick={() => act({ kind: "all" }, () => api("/notifications/read-all", { method: "PATCH" }))}
        >
          Mark all as read
        </button>
      </div>
      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}

      <ul className="space-y-3.5">
        {shown.map((n, index) => {
          const href = notificationLink(n);
          const read = () =>
            api(`/notifications/${encodeURIComponent(n.id)}/read`, {
              method: "PATCH",
            });
          return (
            <li
              key={n.id}
              data-unread={n.read ? undefined : ""}
              className="dispatch-envelope rise-in grid grid-cols-[minmax(0,1fr)_auto] gap-4 p-5 pl-7"
              style={{ ["--delay" as string]: `${Math.min(index, 8) * 0.055}s` }}
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-navy/65">
                  {notificationTopic(n.type)} · {WHEN.format(new Date(n.createdAt))}
                  {!n.read && <span className="ml-2 text-magenta-deep">Unread</span>}
                </p>
                <h2
                  className={`mt-1.5 font-display text-lg italic tracking-[-0.02em] text-navy ${n.read ? "font-bold" : "font-extrabold"}`}
                >
                  {n.title}
                </h2>
                <p className="mt-1.5 max-w-[62ch] text-sm leading-6 text-navy/80">{n.message}</p>
                <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-navy/15 pt-3">
                  {href && (
                    <Link
                      href={href}
                      className={ui.link}
                      onClick={() => {
                        if (!n.read) void read().then(changed, () => undefined);
                      }}
                    >
                      Open booking
                    </Link>
                  )}
                  {!n.read && (
                    <button type="button" className={ui.link} onClick={() => act({ kind: "read", id: n.id }, read)}>
                      Mark as read
                    </button>
                  )}
                  <button type="button" className={ui.link} onClick={() => setRemoving(n)}>
                    Delete
                  </button>
                </div>
              </div>
              <Postmark
                topic={notificationTopic(n.type)}
                at={n.createdAt}
                fresh={!n.read}
              />
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={removing !== null}
        title="Delete this notification?"
        message={
          removing
            ? `"${removing.title}" will be removed for good. The booking it is about is not changed.`
            : ""
        }
        confirmLabel="Delete"
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

type Change = { kind: "read"; id: string } | { kind: "all" } | { kind: "remove"; id: string };

const POST_DAY = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "short",
});

/** A round postmark with the topic and day, and the wavy cancel lines beside it */
function Postmark({
  topic,
  at,
  fresh,
}: {
  topic: string;
  at: string;
  fresh: boolean;
}) {
  return (
    <div
      aria-hidden
      className={`hidden items-center gap-1 self-center pr-2 sm:flex ${fresh ? "text-navy" : "text-navy/35"}`}
    >
      <svg viewBox="0 0 40 30" className="h-8 w-10">
        {[6, 13, 20].map((y) => (
          <path
            key={y}
            d={`M0 ${y} q5 -4 10 0 t10 0 t10 0 t10 0`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
          />
        ))}
      </svg>
      <div
        className={`grid size-[4.6rem] -rotate-12 place-items-center rounded-full border-2 text-center ${
          fresh ? "border-navy bg-cream/60" : "border-current"
        }`}
      >
        <div>
          <p className="text-[0.55rem] font-bold uppercase tracking-[0.16em]">
            {topic}
          </p>
          <p className={`font-display text-sm font-extrabold italic uppercase leading-tight ${fresh ? "text-magenta-deep" : ""}`}>
            {POST_DAY.format(new Date(at))}
          </p>
          <p className="text-[0.5rem] font-bold uppercase tracking-[0.18em]">
            contrail
          </p>
        </div>
      </div>
    </div>
  );
}
