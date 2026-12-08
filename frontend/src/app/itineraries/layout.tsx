import { Manrope, Poppins } from "next/font/google";
import type { ReactNode } from "react";

import { ItineraryFrame } from "@/features/itineraries/components/Frame";

// Contrail's type: Poppins italic for display, Manrope for reading
// (docs/design-direction.md in aequate/swp-contrail)
const display = Poppins({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-poppins",
  display: "swap",
});
const body = Manrope({ subsets: ["latin"], variable: "--font-manrope", display: "swap" });

export default function ItinerariesLayout({ children }: { children: ReactNode }) {
  return (
    <div className={`${display.variable} ${body.variable} flex min-h-screen flex-1 flex-col bg-cream font-body text-ink [color-scheme:light]`}>
      <ItineraryFrame>{children}</ItineraryFrame>
    </div>
  );
}
