"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { ui } from "@/features/platform/ui";
import { ConfirmDialog } from "./ConfirmDialog";
import { formatDate } from "./query";
import { roleLabels, type Account } from "./types";
import { refreshAccountVisibility } from "./actions";

type Action = "suspend" | "reactivate" | "reset-password";
const labels: Record<Action, string> = { suspend: "Suspend account", reactivate: "Reactivate account", "reset-password": "Reset password" };

export function AccountsTable({ accounts }: { accounts: Account[] }) {
  const router = useRouter();
  const [selection, setSelection] = useState<{ account: Account; action: Action } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [secret, setSecret] = useState<{ email: string; password: string } | null>(null);

  function choose(account: Account, action: Action) {
    setError("");
    setMessage("");
    setSecret(null);
    setSelection({ account, action });
  }

  async function apply() {
    if (!selection || busy) return;
    setBusy(true);
    setError("");
    try {
      const { account, action } = selection;
      if (action === "reset-password") {
        const result = await api<{ message: string; temporaryPassword: string }>(`/admin/users/${account.id}/reset-password`, { method: "POST" });
        setSecret({ email: account.email, password: result.temporaryPassword });
        setMessage(result.message);
      } else {
        const result = await api<{ message: string }>(`/admin/accounts/${account.id}/${action}`, { method: "PATCH" });
        setMessage(result.message);
        await refreshAccountVisibility();
      }
      setSelection(null);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-4">
    {message && <p className={ui.success} role="status">{message}</p>}
    {secret && <section aria-label="New temporary password" className={`${ui.card} space-y-3 border-amber-300`}>
      <h2 className={ui.subtitle}>Temporary password for {secret.email}</h2>
      <p className={ui.muted}>Share this with the account holder through a trusted channel. They must choose a new password on their next login.</p>
      <label className={ui.label} htmlFor="generated-password">Temporary password</label>
      <input id="generated-password" className={`${ui.input} font-mono`} type="text" value={secret.password} readOnly autoComplete="off" onFocus={(event) => event.target.select()} />
      <button className={ui.secondary} onClick={() => setSecret(null)}>Dismiss password</button>
    </section>}
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className={ui.table}>
        <caption className="sr-only">Registered accounts and access management</caption>
        <thead><tr>{["Account", "Role", "Status", "Registered", "Actions"].map((label) => <th className={ui.th} scope="col" key={label}>{label}</th>)}</tr></thead>
        <tbody>{accounts.map((account) => <tr key={account.id} className="border-t border-slate-100">
          <td className={ui.td}><p className="font-medium">{account.name}</p><p className={ui.muted}>{account.email}</p><details className={`${ui.muted} mt-1`}><summary className="cursor-pointer">Account ID</summary><span className="break-all font-mono">{account.id}</span></details></td>
          <td className={ui.td}>{roleLabels[account.role]}</td>
          <td className={ui.td}><span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${account.status === "active" ? "bg-emerald-50 text-emerald-800" : account.status === "suspended" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"}`}>{account.status}</span></td>
          <td className={`${ui.td} whitespace-nowrap`}>{formatDate(account.createdAt)}</td>
          <td className={ui.td}>{account.role === "admin" ? <span className={ui.muted}>Protected administrator</span> : <div className="flex min-w-40 flex-wrap gap-2">
            {account.status === "active" && <button disabled={busy} className={ui.secondary} onClick={() => choose(account, "suspend")} aria-label={`Suspend ${account.email}`}>Suspend</button>}
            {account.status === "suspended" && <button disabled={busy} className={ui.secondary} onClick={() => choose(account, "reactivate")} aria-label={`Reactivate ${account.email}`}>Reactivate</button>}
            <button disabled={busy} className={ui.secondary} onClick={() => choose(account, "reset-password")} aria-label={`Reset password for ${account.email}`}>Reset password</button>
            {account.status === "deactivated" && <span className={ui.muted}>Self-deactivated accounts cannot be reactivated here.</span>}
          </div>}</td>
        </tr>)}</tbody>
      </table>
    </div>
    {selection && <ConfirmDialog title={labels[selection.action]} confirmLabel={labels[selection.action]} busy={busy} onConfirm={apply} onCancel={() => { setSelection(null); setError(""); }}>
      <p>Account: <strong>{selection.account.name}</strong> ({selection.account.email})</p>
      <p>{selection.action === "suspend" ? "This ends the account's current session and prevents login. You can reactivate a suspended account later." : selection.action === "reactivate" ? "This restores access to the suspended account and clears its failed-login lockout." : "This replaces the current password and ends the account's session. A temporary password will be shown once here."}</p>
      {error && <p role="alert" className={ui.error}>{error}</p>}
    </ConfirmDialog>}
  </div>;
}
