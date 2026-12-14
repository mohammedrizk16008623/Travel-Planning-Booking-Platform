import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/features/platform/server";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
import { Loading } from "@/features/platform/components";

const sections = [
  ["Accounts", "/admin/accounts", "Find travellers and moderators, manage access, and reset passwords."],
  ["Providers", "/admin/providers", "See every hotel and airline, and deactivate or reactivate them."],
  ["Add an airline", "/admin/airlines/new", "Create an airline profile before assigning its moderator."],
  ["Add a hotel", "/admin/hotels/new", "Create a hotel profile, then assign it a moderator."],
  ["Add a moderator", "/admin/moderators", "Create a moderator account for one hotel or airline."],
  ["Bookings", "/admin/bookings", "Inspect flight and hotel bookings across the platform."],
  ["Content reports", "/admin/reports", "Review reported content and take moderation action."],
  ["Audit logs", "/admin/audit-logs", "Review the history of administrative actions."],
  ["Provider analytics", "/admin/analytics", "Inspect bookings and revenue for a selected period."],
];

export default function AdminPage() {
  return <main className={ui.page}><Suspense fallback={<Loading />}><Overview /></Suspense></main>;
}

async function Overview() {
  const user = await requireUser("/admin", ["admin"]);
  return <>
    <p className="mb-2 text-[0.7rem] font-bold uppercase tracking-[0.14em] text-navy/60">Administration</p>
    <h1 className={ui.title}>Welcome, {user.name}</h1>
    <p className={`${ui.muted} mb-8 mt-3`}>Manage access, oversee bookings, and keep the travel community safe.</p>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {sections.map(([title, href, description]) => <Link key={href} href={href} prefetch={false} className={`${ui.card} panel panel-lift block`}>
        <h2 className={ui.subtitle}>{title} <span aria-hidden="true">→</span></h2>
        <p className={`${ui.muted} mt-3`}>{description}</p>
      </Link>)}
    </div>
    <p className={`${ui.muted} mt-8`}>Administrator accounts are provisioned through the platform seed process. This workspace creates moderator accounts only.</p>
  </>;
}
