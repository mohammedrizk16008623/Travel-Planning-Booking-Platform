
"use client";

import { useState, type FormEvent } from "react";
import {
  PaymentElement,
  useElements,
  useStripe,
} from "@stripe/react-stripe-js";

import { contrailUi as ui } from "@/features/platform/contrail-ui";
import { cardForm } from "./stripe";

interface Props {
  paymentId: string;
  holdExpiresAt: string | null;
  onSubmitted: () => void;
  onError: (message: string) => void;
}

export function StripePaymentForm({
  paymentId,
  holdExpiresAt,
  onSubmitted,
  onError,
}: Props) {
  const stripe = useStripe();
  const elements = useElements();

  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [expired, setExpired] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!stripe || !elements || submitting) return;

    const expiry = holdExpiresAt
      ? Date.parse(holdExpiresAt)
      : NaN;

    if (!Number.isFinite(expiry) || expiry <= Date.now()) {
      setExpired(true);
      onError("The booking hold has expired.");
      return;
    }

    setSubmitting(true);
    onError("");

    try {
      const returnUrl = new URL(
        window.location.pathname,
        window.location.origin,
      );

      returnUrl.searchParams.set("payment_id", paymentId);

      const result = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: returnUrl.toString(),
        },
        redirect: "if_required",
      });

      if (result.error) {
        onError(
          result.error.message ??
            "Payment failed. Please check your details and try again.",
        );
        return;
      }

      // Stripe confirmation is not booking confirmation.
      // Wait for the backend's verified webhook processing.
      onSubmitted();
    } catch {
      onError(
        "Unable to complete the Stripe request. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      className="space-y-5"
    >
      <PaymentElement
        onReady={() => setReady(true)}
        options={cardForm}
      />

      {expired && (
        <p role="alert" className={ui.error}>
          Your booking hold has expired.
          Create a new booking before paying.
        </p>
      )}

      <button
        type="submit"
        className={`${ui.button} w-full`}
        disabled={
          !stripe ||
          !elements ||
          !ready ||
          submitting ||
          expired
        }
      >
        {submitting ? "Processing payment..." : "Pay securely"}
      </button>

      <p className={ui.muted}>
        Card details are securely handled by Stripe.
        Your booking is confirmed only after our server
        verifies the payment.
      </p>
    </form>
  );
}
