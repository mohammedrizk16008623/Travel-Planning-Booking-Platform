import type { Metadata } from "next";

import { SectionMenu, SiteShell } from "@/components/site/SiteShell";

export const metadata: Metadata = {
  title: { default: "Administration", template: "%s | Administration" },
  robots: { index: false, follow: false },
};

const LINKS = [
  { href: "/admin", label: "Overview" },
  { href: "/admin/accounts", label: "Accounts" },
  { href: "/admin/hotels/new", label: "Hotels" },
  { href: "/admin/moderators", label: "Moderators" },
  { href: "/admin/providers", label: "Providers" },
  { href: "/admin/bookings", label: "Bookings" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/audit-logs", label: "Audit logs" },
  { href: "/admin/analytics", label: "Analytics" },
  { href: "/account", label: "My account" },
] as const;

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <SiteShell menu={<SectionMenu label="Administration" links={LINKS} />}>{children}</SiteShell>;
}
