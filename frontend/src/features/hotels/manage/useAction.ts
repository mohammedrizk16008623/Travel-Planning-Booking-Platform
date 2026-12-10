"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { errorMessage } from "@/features/platform/errors";

/**
 * Runs one moderator change: shows busy, error and success states and
 * reloads the server data afterwards so every section stays in step.
 */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function run(work: () => Promise<unknown>, done: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await work();
      setSuccess(done);
      router.refresh();
      return true;
    } catch (cause) {
      setError(errorMessage(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return { busy, error, success, run, setError };
}
