import type { ReactNode } from "react";

import { SiteShell } from "@/components/site/SiteShell";

/** Paying for a booking and reviewing its policies (PAY-01, PAY-02) */
export default function BookingCheckoutLayout({ children }: { children: ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
