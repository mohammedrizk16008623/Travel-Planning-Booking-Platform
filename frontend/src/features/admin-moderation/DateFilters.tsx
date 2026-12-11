"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { dateRangeError } from "./format";
import { ui } from "./ui";

export function DateFilters({
  from,
  to,
  action,
  initialError,
}: {
  from: string;
  to: string;
  action: string;
  initialError?: string;
}) {
  const [error, setError] = useState(initialError ?? "");

  function submit(event: FormEvent<HTMLFormElement>) {
    const data = new FormData(event.currentTarget);
    const problem = dateRangeError(
      String(data.get("startDate") ?? ""),
      String(data.get("endDate") ?? ""),
    );

    setError(problem ?? "");
    if (problem) event.preventDefault();
  }

  return (
    <form action="/admin/audit-logs" className={`${ui.card} space-y-4`} onSubmit={submit}>
      <div className="grid items-end gap-4 sm:grid-cols-3">
        <div>
          <label htmlFor="audit-from" className={ui.label}>From (UTC)</label>
          <input id="audit-from" name="startDate" type="date" className={ui.input}
            defaultValue={from} onChange={() => setError("")} />
        </div>
        <div>
          <label htmlFor="audit-to" className={ui.label}>Through (UTC)</label>
          <input id="audit-to" name="endDate" type="date" className={ui.input}
            defaultValue={to} onChange={() => setError("")} />
        </div>
        <div>
          <label htmlFor="audit-action" className={ui.label}>Action code</label>
          <input id="audit-action" name="action" className={ui.input}
            defaultValue={action} placeholder="e.g. CONTENT_HIDDEN" />
        </div>
      </div>
      {error && <p role="alert" className={ui.error}>{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={ui.button}>Apply filters</button>
        <Link className={ui.secondary} href="/admin/audit-logs">Clear</Link>
      </div>
    </form>
  );
}
