"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { refreshAccountVisibility } from "./actions";
import { ConfirmDialog } from "./ConfirmDialog";
import { formatDate } from "./query";
import { roleLabels, type Account } from "./types";
import { ui } from "./ui";

type Action = "suspend" | "reactivate" | "reset-password";

const labels: Record<Action, string> = {
  suspend: "Suspend account",
  reactivate: "Reactivate account",
  "reset-password": "Reset password",
};

const consequences: Record<Action, string> = {
  suspend: "This ends the account’s current session and prevents sign-in.",
  reactivate: "This restores sign-in access and clears the failed-login lockout.",
  "reset-password": "This replaces the current password and ends the account’s session. A temporary password will be shown here.",
};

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
    const { account, action } = selection;
    setBusy(true);
    setError("");

    try {
      if (action === "reset-password") {
        const result = await api<{ message: string; temporaryPassword: string }>(
          `/admin/users/${account.id}/reset-password`,
          { method: "POST" },
        );
        setSecret({ email: account.email, password: result.temporaryPassword });
        setMessage(result.message);
      } else {
        const result = await api<{ message: string }>(
          `/admin/accounts/${account.id}/${action}`,
          { method: "PATCH" },
        );
        setSelection(null);
        setMessage(result.message);
        try {
          await refreshAccountVisibility();
        } catch {
          setMessage(`${result.message} Public pages may take longer to refresh.`);
        }
      }

      setSelection(null);
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {message && <p className={ui.success} role="status">{message}</p>}
      {secret && (
        <section aria-label="New temporary password" className={`${ui.card} space-y-3`}>
          <h2 className={ui.subtitle}>Temporary password for {secret.email}</h2>
          <p className={ui.muted}>Share it privately. The account holder must replace it on their next sign-in.</p>
          <label className={ui.label} htmlFor="generated-password">Temporary password</label>
          <input
            id="generated-password"
            className={`${ui.input} font-mono`}
            value={secret.password}
            readOnly
            autoComplete="off"
            onFocus={(event) => event.currentTarget.select()}
          />
          <button type="button" className={ui.secondary} onClick={() => setSecret(null)}>
            Dismiss password
          </button>
        </section>
      )}
      <div className="min-w-0 overflow-x-auto border border-navy/20 bg-cream-light">
        <table className={ui.table}>
          <caption className="sr-only">Registered accounts and access management</caption>
          <thead>
            <tr>
              {["Account", "Role", "Status", "Registered", "Actions"].map((label) => (
                <th key={label} scope="col" className={ui.th}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.id}>
                <td className={ui.td}>
                  <p className="font-medium">{account.name}</p>
                  <p className={ui.muted}>{account.email}</p>
                  <details className={`${ui.muted} mt-1`}>
                    <summary className="cursor-pointer">Account ID</summary>
                    <span className="break-all font-mono">{account.id}</span>
                  </details>
                </td>
                <td className={ui.td}>{roleLabels[account.role]}</td>
                <td className={`${ui.td} capitalize`}>{account.status}</td>
                <td className={`${ui.td} whitespace-nowrap`}>{formatDate(account.createdAt)}</td>
                <td className={ui.td}>
                  {account.role === "admin" ? (
                    <span className={ui.muted}>Protected administrator</span>
                  ) : (
                    <div className="flex min-w-40 flex-wrap gap-2">
                      {account.status === "active" && (
                        <button type="button" disabled={busy} className={ui.secondary}
                          onClick={() => choose(account, "suspend")}
                          aria-label={`Suspend ${account.email}`}>
                          Suspend
                        </button>
                      )}
                      {account.status === "suspended" && (
                        <button type="button" disabled={busy} className={ui.secondary}
                          onClick={() => choose(account, "reactivate")}
                          aria-label={`Reactivate ${account.email}`}>
                          Reactivate
                        </button>
                      )}
                      <button type="button" disabled={busy} className={ui.secondary}
                        onClick={() => choose(account, "reset-password")}
                        aria-label={`Reset password for ${account.email}`}>
                        Reset password
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selection && (
        <ConfirmDialog
          title={labels[selection.action]}
          confirmLabel={labels[selection.action]}
          busy={busy}
          onConfirm={apply}
          onCancel={() => { setSelection(null); setError(""); }}
        >
          <p><strong>{selection.account.name}</strong> ({selection.account.email})</p>
          <p>{consequences[selection.action]}</p>
          {error && <p role="alert" className={ui.error}>{error}</p>}
        </ConfirmDialog>
      )}
    </div>
  );
}