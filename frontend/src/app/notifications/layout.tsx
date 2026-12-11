import type { ReactNode } from "react";

import { SiteShell } from "@/components/site/SiteShell";

/** All and Unread are the page's own tabs; the bell and my bookings are in the navbar */
export default function NotificationsLayout({ children }: { children: ReactNode }) {
  return <SiteShell>{children}</SiteShell>;
}
