"use client";

import Link from "next/link";
import { useState } from "react";
import { ui } from "@/features/platform/ui";
import { dateRangeError, readable } from "./format";

const actions = ["ACCOUNT_SUSPENDED", "ACCOUNT_REACTIVATED", "PASSWORD_RESET", "MODERATOR_CREATED", "PROVIDER_DEACTIVATED", "PROVIDER_REACTIVATED", "REPORT_DISMISSED", "CONTENT_HIDDEN", "CONTENT_DELETED"];

export function DateFilters({ mode, from = "", to = "", action = "", type = "", initialError = "" }: {
  mode: "audit" | "analytics"; from?: string; to?: string; action?: string; type?: string; initialError?: string;
}) {
  const [error, setError] = useState(initialError);
  const analytics = mode === "analytics";
  const path = analytics ? "/admin/analytics" : "/admin/audit-logs";
  return <form action={path} className={`${ui.card} space-y-4`} onSubmit={(event) => {
    const data = new FormData(event.currentTarget);
    const problem = dateRangeError(String(data.get(analytics ? "from" : "startDate")), String(data.get(analytics ? "to" : "endDate")));
    setError(problem ?? "");
    if (problem) event.preventDefault();
  }}>
    <div className="grid items-end gap-4 sm:grid-cols-3">
      <div><label htmlFor={`${mode}-from`} className={ui.label}>From (UTC)</label><input id={`${mode}-from`} name={analytics ? "from" : "startDate"} type="date" required={analytics} className={ui.input} defaultValue={from} aria-describedby={error ? `${mode}-error` : undefined} /></div>
      <div><label htmlFor={`${mode}-to`} className={ui.label}>Through (UTC)</label><input id={`${mode}-to`} name={analytics ? "to" : "endDate"} type="date" required={analytics} className={ui.input} defaultValue={to} aria-describedby={error ? `${mode}-error` : undefined} /></div>
      {analytics ? <div><label htmlFor="analytics-type" className={ui.label}>Provider type</label><select id="analytics-type" name="type" defaultValue={type} className={ui.input}><option value="">All providers</option><option value="airline">Airlines</option><option value="hotel">Hotels</option></select></div> : <div><label htmlFor="audit-action" className={ui.label}>Action</label><select id="audit-action" name="action" defaultValue={action} className={ui.input}><option value="">All actions</option>{action && !actions.includes(action) && <option value={action}>{readable(action)}</option>}{actions.map((value) => <option key={value} value={value}>{readable(value)}</option>)}</select></div>}
    </div>
    {error && <p id={`${mode}-error`} role="alert" className={ui.error}>{error}</p>}
    <p className={ui.muted}>Both dates are inclusive. {analytics ? "Bookings are counted by payment date." : "Leave dates empty to view all recorded actions."}</p>
    <div className="flex flex-wrap gap-2"><button type="submit" className={ui.button}>Apply filters</button><Link className={ui.secondary} href={path}>Reset</Link></div>
  </form>;
}
