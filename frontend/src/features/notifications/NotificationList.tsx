"use client";

import "@/features/flight-bookings/components/motion.css";
import "@/features/flight-bookings/components/poster2d.css";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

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
 * marks it read first.
 */
export function NotificationList({
  items,
  unreadCount,
}: {
  items: AppNotification[];
  unreadCount: number;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<AppNotification | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);

  async function run(key: string, work: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await work();
      changed();
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(`delete-${removing.id}`);
    setDialogError(null);
    try {
      await api(`/notifications/${encodeURIComponent(removing.id)}`, {
        method: "DELETE",
      });
      setRemoving(null);
      changed();
      router.refresh();
    } catch (cause) {
      setDialogError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm font-semibold tabular-nums text-navy">
          {unreadCount ? `${unreadCount} unread in your tray` : "All caught up"}
        </p>
        <button
          type="button"
          className={ui.secondary}
          disabled={unreadCount === 0 || busy !== null}
          onClick={() =>
            run("all", () =>
              api("/notifications/read-all", { method: "PATCH" }),
            )
          }
        >
          {busy === "all" ? "Marking…" : "Mark all as read"}
        </button>
      </div>
      {error && (
        <p role="alert" className={ui.error}>
          {error}
        </p>
      )}

      <ul className="space-y-3.5">
        {items.map((n, index) => {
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
                    <button
                      type="button"
                      className={ui.link}
                      disabled={busy !== null}
                      onClick={() => run(n.id, read)}
                    >
                      {busy === n.id ? "Marking…" : "Mark as read"}
                    </button>
                  )}
                  <button
                    type="button"
                    className={ui.link}
                    disabled={busy !== null}
                    onClick={() => {
                      setDialogError(null);
                      setRemoving(n);
                    }}
                  >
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
        busy={busy !== null && busy.startsWith("delete")}
        error={dialogError}
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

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
