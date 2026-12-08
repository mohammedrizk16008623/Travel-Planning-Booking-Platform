
"use client";

import {
  useCallback,
  useEffect,
  useState,
} from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";

import {
  formatRefundMajor,
  formatRefundMinor,
  matchesBooking,
  refundExplanation,
} from "./types";

import type {
  BookingRefundSummary,
  RefundDetails,
} from "./types";

interface Props {
  bookingType: "hotel" | "flight";
  bookingId: string;
  bookingReference: string | null;

  summary: BookingRefundSummary;
  currency: string | null;
}

/**
 * PAY-03
 *
 * Displays booking refund information and retrieves
 * the authoritative refund status from NestJS.
 *
 * GET /api/refunds/:id
 */
export function RefundStatus({
  bookingType,
  bookingId,
  bookingReference,
  summary,
  currency,
}: Props) {
  const [details, setDetails] =
    useState<RefundDetails | null>(null);

  const [loading, setLoading] =
    useState(Boolean(summary.refundId));

  const [error, setError] =
    useState<string | null>(null);

  /**
   * Retrieve the latest refund information.
   */
  const loadRefund = useCallback(async (
  signal?: AbortSignal,
) => {
  if (signal?.aborted || !summary.refundId) {
    return;
  }

    setLoading(true);
    setError(null);

    try {
      const result = await api<RefundDetails>(
        `/refunds/${encodeURIComponent(summary.refundId)}`,
      );

      if (signal?.aborted) {
        return;
      }

      if (
        !matchesBooking(
          result,
          bookingType,
          bookingId,
          summary.refundId,
        )
      ) {
        throw new Error(
          "The refund does not belong to this booking.",
        );
      }

      setDetails(result);
    } catch (cause) {
      if (signal?.aborted) {
        return;
      }

      setError(errorMessage(cause));
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [
    bookingType,
    bookingId,
    summary.refundId,
  ]);

  /**
   * Load the refund when the component mounts
   * or the refund ID changes.
   */
  useEffect(() => {
  const controller = new AbortController();

  // Defer the initial request so state updates
  // are not performed synchronously in the effect.
  void Promise.resolve().then(() => {
    if (!controller.signal.aborted) {
      return loadRefund(controller.signal);
    }
  });

  return () => {
    controller.abort();
  };
}, [loadRefund]);


  /**
   * The backend refund endpoint is authoritative
   * whenever detailed data is available.
   */
  const status =
    details?.status ?? summary.status;

  const amount = details
    ? formatRefundMinor(
        details.amountMinor,
        details.currency,
      )
    : formatRefundMajor(
        summary.amount,
        currency,
      );

  return (
    <section
      aria-labelledby="refund-heading"
      className={
        "panel space-y-5 p-5 text-navy sm:p-6"
      }
    >
      {/* Heading and current status */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p
            className={
              "text-xs font-bold uppercase " +
              "tracking-[0.14em] text-magenta"
            }
          >
            Payment reversal
          </p>

          <h2
            id="refund-heading"
            className={
              "mt-2 font-display text-2xl " +
              "font-extrabold italic tracking-tight"
            }
          >
            Your refund
          </h2>
        </div>

        <span
          role="status"
          className={
            "border-[1.5px] border-navy " +
            "bg-cream px-3 py-2 " +
            "text-xs font-bold uppercase " +
            "tracking-wider"
          }
        >
          {status}
        </span>
      </div>

      {/* Refund amount */}
      <div>
        <p className="text-xs font-bold uppercase tracking-wider text-navy/70">
          Refund amount
        </p>

        <p className="mt-2 font-display text-2xl font-bold">
          {amount}
        </p>

        {summary.amount > 0 && (
          <p className="mt-2 text-sm text-navy/70">
            {summary.percentage}% of booking total
          </p>
        )}
      </div>

      {/* Human-readable status explanation */}
      <p className="text-sm leading-6 text-navy/80">
        {refundExplanation(status)}
      </p>

      {/* Booking reference */}
      {bookingReference && (
        <div className="border-t border-navy/20 pt-4">
          <p className="text-xs font-bold uppercase tracking-wider text-navy/70">
            Booking reference
          </p>

          <p className="mt-1 font-display font-semibold">
            {bookingReference}
          </p>
        </div>
      )}

      {/* Detailed information */}
      {details && (
        <div className="space-y-2 border-t border-navy/20 pt-4">
          <p className="text-xs font-bold uppercase tracking-wider text-navy/70">
            Refund information
          </p>

          <p className="text-sm">
            Status: {details.status}
          </p>

          <p className="text-sm">
            Last updated:{" "}
            {new Date(details.updatedAt).toLocaleString(
              "en-EG",
            )}
          </p>
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <p role="status" className="text-sm text-navy/70">
          Checking refund status...
        </p>
      )}

      {/* Error state */}
      {error && (
        <p
          role="alert"
          className={
            "border-[1.5px] border-magenta " +
            "bg-magenta/10 p-3 text-sm text-navy"
          }
        >
          Unable to retrieve the latest refund details:
          {" "}
          {error}

          {" "}The booking&apos;s recorded status is
          shown above and may be outdated.
        </p>
      )}

      {/* Refresh action */}
      {summary.refundId && (
        <button
          type="button"
          onClick={() => void loadRefund()}
          disabled={loading}
          className={
            "btn-slant text-sm " +
            "focus-visible:outline-2 " +
            "focus-visible:outline-offset-4 " +
            "focus-visible:outline-magenta"
          }
        >
          <span>
            {loading
              ? "Checking status..."
              : "Refresh refund status"}
          </span>
        </button>
      )}

      {/* Refund exists but has no record ID yet */}
      {!summary.refundId && summary.amount > 0 && (
        <p className="text-sm text-navy/70">
          Detailed refund tracking is not yet
          available for this booking.
          Check again later.
        </p>
      )}
    </section>
  );
}
