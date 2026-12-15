"use client";
import { useState } from "react";
import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

export function LogoutButton() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setBusy(true); setError("");
    try {
      await api("/auth/logout", { method: "POST" });
      // End the document lifetime so another user's cached pages cannot survive.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login?notice=logout");
    } catch (error) { setError(errorMessage(error)); setBusy(false); }
  }
  return <div><button type="button" className={ui.secondary} disabled={busy} onClick={logout}>{busy ? "Logging out…" : "Log out"}</button>{error && <p role="alert" className={`${ui.error} mt-2`}>{error}</p>}</div>;
}
