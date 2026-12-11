import { ui } from "../ui";

export function Status({ error, success }: { error: string | null; success: string | null }) {
  if (error) return <p role="alert" className={ui.error}>{error}</p>;
  if (success) return <p role="status" className={ui.success}>{success}</p>;
  return null;
}
