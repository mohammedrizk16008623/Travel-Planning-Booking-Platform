import type { Metadata } from "next";
import { IBM_Plex_Mono, Manrope, Poppins } from "next/font/google";
import "./globals.css";
import { FieldValidity } from "@/features/platform/FieldValidity";

// Display: a heavy geometric sans, set in italic for the wordmark and headings
// (the concept's poster type). Body: a clean, open grotesque for reading
const display = Poppins({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  style: ["normal", "italic"],
  variable: "--font-poppins",
  display: "swap",
});
const body = Manrope({ subsets: ["latin"], variable: "--font-manrope", display: "swap" });
// Instruments: a light technical monospace for the hero's flight readout
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["300", "400"], variable: "--font-plex-mono", display: "swap" });

export const metadata: Metadata = {
  title: "Contrail",
  description: "Plan flights, book hotels and build itineraries, then go further with Contrail.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${mono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col">
        {children}
        {/* GEN-02: each form field shows its own error under it */}
        <FieldValidity />
      </body>
    </html>
  );
}
