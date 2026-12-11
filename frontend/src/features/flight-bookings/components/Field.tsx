import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";

import { ui } from "../ui";

/**
 * A labelled field with its own error under it (GEN-02). The error is tied
 * to the control with aria-invalid and aria-describedby.
 */
export function Field({ label, error, children, className = "block" }: { label: string; error?: string; children: ReactNode; className?: string }) {
  const id = useId();
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        "aria-invalid": error ? true : undefined,
        "aria-describedby": error ? id : undefined,
      })
    : children;
  return (
    <label className={className}>
      <span className={ui.label}>{label}</span>
      {control}
      {error && (
        <span id={id} className="mt-1 block text-xs font-semibold text-magenta-deep">
          {error}
        </span>
      )}
    </label>
  );
}
