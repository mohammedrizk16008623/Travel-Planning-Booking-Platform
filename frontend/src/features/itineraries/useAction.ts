"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { errorMessage } from "@/features/platform/errors";

/**
 * One request at a time from a form or button: tracks busy and the error
 * message, and on success re-renders the page's server data
 * (router.refresh), so day numbers, dates and totals come from the backend.
 */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run<T>(
    request: () => Promise<T>,
    { refresh = true }: { refresh?: boolean } = {},
  ): Promise<{ ok: true; value: T } | { ok: false }> {
    setBusy(true);
    setError(null);
    try {
      const value = await request();
      if (refresh) router.refresh();
      return { ok: true, value };
    } catch (cause) {
      setError(errorMessage(cause));
      return { ok: false };
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, setError, run };
}
