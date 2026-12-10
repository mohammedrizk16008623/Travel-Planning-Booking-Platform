import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: { default: "Administration", template: "%s | Administration" },
  robots: { index: false, follow: false },
};

const links = [
  ["/admin", "Overview"], ["/admin/accounts", "Accounts"], ["/admin/hotels/new", "Hotels"], ["/admin/moderators", "Moderators"],
  ["/admin/providers", "Providers"], ["/admin/bookings", "Bookings"], ["/admin/reports", "Reports"],
  ["/admin/audit-logs", "Audit logs"], ["/admin/analytics", "Analytics"],
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-screen bg-slate-50 text-slate-900 [color-scheme:light]">
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto max-w-7xl px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/admin" className="font-semibold tracking-tight" prefetch={false}>Platform administration</Link>
          <Link href="/account" className="text-sm text-blue-700 underline-offset-4 hover:underline" prefetch={false}>My account</Link>
        </div>
        <nav aria-label="Administration" className="mt-4 flex flex-wrap gap-x-5 gap-y-3 text-sm">
          {links.map(([href, label]) => <Link key={href} href={href} prefetch={false} className="rounded-sm text-slate-600 hover:text-blue-700 focus-visible:outline-2 focus-visible:outline-blue-700">{label}</Link>)}
        </nav>
      </div>
    </header>
    {children}
  </div>;
}
