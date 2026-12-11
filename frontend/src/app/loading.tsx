import { PageLoading } from "@/components/site/PageLoading";

/** Shown while any page is on its way, in place of a half-drawn page (GEN-16) */
export default function Loading() {
  return (
    <div className="flex min-h-dvh w-full flex-1 bg-cream">
      <PageLoading className="min-h-dvh" />
    </div>
  );
}
