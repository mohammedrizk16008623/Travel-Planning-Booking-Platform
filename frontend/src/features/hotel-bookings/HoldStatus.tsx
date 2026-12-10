"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { contrailUi as ui } from "@/features/platform/contrail-ui";

export function HoldStatus({ expiresAt }: { expiresAt: string }) {
  const router = useRouter();
  const [seconds, setSeconds] = useState<number | null>(null);

  useEffect(() => {
    const tick = () =>
      setSeconds(Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const clock = setInterval(tick, 1000);
    const check = setInterval(() => router.refresh(), 5000);
    return () => {
      clearInterval(clock);
      clearInterval(check);
    };
  }, [expiresAt, router]);

  return (
    <p role="status" className={ui.error}>
      Not confirmed yet. Waiting for payment to be verified.
      {seconds !== null &&
        ` Rooms held for ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}.`}
    </p>
  );
}