import { ui } from "../ui";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <p role="status" className={`${ui.label} py-10`}>
      {label}
    </p>
  );
}

export function Problem({ message }: { message: string }) {
  return (
    <p role="alert" className={ui.error}>
      {message}
    </p>
  );
}
