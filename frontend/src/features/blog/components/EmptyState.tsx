import Link from "next/link";
import type { ReactNode } from "react";

import { ui } from "../ui";

/** An empty list or search with a useful next action (GEN-04). */
export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: { href: string; label: string };
}) {
  return (
    <div
      className={`${ui.card} flex flex-col items-center gap-3 py-10 text-center`}
    >
      <p className="font-medium">{title}</p>
      {children && <div className={ui.muted}>{children}</div>}
      {action && (
        <Link href={action.href} className={ui.button}>
          {action.label}
        </Link>
      )}
    </div>
  );
}
