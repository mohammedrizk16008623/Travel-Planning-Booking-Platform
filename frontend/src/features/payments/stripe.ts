"use client";

import { loadStripe, type Appearance, type StripePaymentElementOptions } from "@stripe/stripe-js";

const KEY = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";

/** PAY-01: Stripe in test mode only; null when the site has no test key. */
export const stripePromise = KEY.startsWith("pk_test_")
  ? // Without Stripe's floating test-mode badge, which covers the page's corner
    loadStripe(KEY, { developerTools: { assistant: { enabled: false } } })
  : null;

/** A plain card form: no offer to save the card with Stripe's Link, which doubles its length. */
export const cardForm: StripePaymentElementOptions = { layout: "tabs", wallets: { link: "never" } };

/** Stripe's fields as the site's own: cream-light boxes with a navy rule and square corners. */
export const cardAppearance: Appearance = {
  theme: "flat",
  variables: {
    colorPrimary: "#232a4d",
    colorText: "#232a4d",
    colorTextSecondary: "#5b607a",
    colorBackground: "#f8eee1",
    colorDanger: "#b51a63",
    borderRadius: "0px",
    fontFamily: "Manrope, system-ui, sans-serif",
    fontSizeBase: "16px",
    spacingGridRow: "18px",
  },
  rules: {
    ".Input": { border: "1.5px solid rgba(35, 42, 77, 0.3)", padding: "11px 12px" },
    ".Input:focus": { border: "1.5px solid #232a4d", boxShadow: "none", outline: "2px solid #e2287e", outlineOffset: "2px" },
    ".Input--invalid": { border: "1.5px solid #e2287e", boxShadow: "none" },
    ".Label": { fontWeight: "700", fontSize: "14px" },
  },
};

export const cardFonts = [{ cssSrc: "https://fonts.googleapis.com/css2?family=Manrope:wght@500;700&display=swap" }];
