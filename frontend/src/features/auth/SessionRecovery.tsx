"use client";
import { useEffect, useState } from "react";
import { refreshSession } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { loginUrl, safeReturnTo } from "@/features/platform/navigation";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

export function SessionRecovery({ next }: { next: string }) {
  const [failure, setFailure] = useState("");
  useEffect(() => {
    let active = true;
    refreshSession().then((valid) => {
      if (active) window.location.replace(valid ? safeReturnTo(next) : `${loginUrl(next)}&notice=expired`);
    }).catch((error) => { if (active) setFailure(errorMessage(error)); });
    return () => { active = false; };
  }, [next]);
  return failure ? <div className="space-y-4"><p role="alert" className={ui.error}>{failure}</p><button className={ui.button} onClick={() => window.location.reload()}>Try again</button></div>
    : <p role="status">Checking your session…</p>;
}
