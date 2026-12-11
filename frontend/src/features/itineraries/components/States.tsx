import { ui } from "../ui";
import { PageLoading } from "@/components/site/PageLoading";

export function Loading({ label = "Loading…" }: { label?: string }) {
  return <PageLoading label={label} />;
}

export function Problem({ message }: { message: string }) {
  return (
    <p role="alert" className={ui.error}>
      {message}
    </p>
  );
}
