import type { ReactNode } from "react";

import { SectionMenu, SiteShell } from "@/components/site/SiteShell";

const LINKS = [
  { href: "/notifications", label: "All" },
  { href: "/notifications?unread=true", label: "Unread" },
  { href: "/flight-bookings", label: "My flights" },
  { href: "/hotel-bookings", label: "My stays" },
] as const;

export default function NotificationsLayout({ children }: { children: ReactNode }) {
  return <SiteShell menu={<SectionMenu label="Notifications" links={LINKS} />}>{children}</SiteShell>;
}
