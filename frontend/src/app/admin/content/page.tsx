import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/features/platform/server";
import { ui } from "@/features/platform/ui";
import { Loading } from "@/features/admin-moderation/components";
import { ContentLookup } from "@/features/admin-moderation/ContentLookup";

export const metadata: Metadata = { title: "Inspect content | Administration" };

export default function ContentPage() {
  return <main className={`${ui.page} space-y-6`}><div><h1 className={ui.title}>Inspect content</h1><p className={ui.muted}>Review a post, comment, hotel review, or public or hidden itinerary.</p></div><Suspense fallback={<Loading />}><Content /></Suspense></main>;
}

async function Content() {
  await requireUser("/admin/content", ["admin"]);
  return <ContentLookup />;
}
