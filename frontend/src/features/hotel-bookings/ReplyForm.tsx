"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { api } from "@/features/platform/client";
import { errorMessage } from "@/features/platform/errors";
import { contrailUi as ui } from "@/features/platform/contrail-ui";

export function ReplyForm({ reviewId }: { reviewId: string }) {
  const router = useRouter();
  const [reply, setReply] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/reviews/${reviewId}/reply`, { method: "POST", body: { reply } });
      router.refresh();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-3 flex flex-col items-start gap-2">
      <label className={`${ui.label} w-full`}>
        Reply as the hotel
        <textarea
          className={ui.input}
          rows={2}
          maxLength={1000}
          value={reply}
          onChange={(e) => setReply(e.target.value)}
        />
      </label>
      {error && <p role="alert" className={ui.error}>{error}</p>}
      <button type="submit" className={ui.button} disabled={busy || !reply.trim()}>
        Send reply
      </button>
    </form>
  );
}