import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireUser, serverApi } from "@/features/platform/server";
import { ApiError } from "@/features/platform/errors";
import { ui } from "@/features/platform/ui";
import { ContentPreview } from "@/features/admin-moderation/ContentPreview";
import { Loading, LoadProblem } from "@/features/admin-moderation/components";
import { contentPath, contentTypes } from "@/features/admin-moderation/format";
import { ModerationActions } from "@/features/admin-moderation/ModerationActions";
import type { ContentType, ModerationContent } from "@/features/admin-moderation/types";

export const metadata: Metadata = { title: "Content review | Administration" };
type Params = Promise<{ type: string; id: string }>;

export default function InspectContentPage({ params }: { params: Params }) {
  return <main className={`${ui.page} space-y-6`}><div className="flex flex-wrap items-center justify-between gap-3"><h1 className={ui.title}>Content review</h1><Link className={ui.secondary} href="/admin/reports">Back to reports</Link></div><Suspense fallback={<Loading label="Loading content…" />}><Content params={params} /></Suspense></main>;
}

async function Content({ params }: { params: Params }) {
  const { type, id } = await params;
  if (!contentTypes.includes(type as ContentType) || !/^[a-f\d]{24}$/i.test(id)) notFound();
  const path = contentPath(type, id);
  await requireUser(path, ["admin"]);
  let content: ModerationContent;
  try { content = await serverApi(`/admin/content/${type}/${id}`); }
  catch (error) {
    if (error instanceof ApiError && error.status === 404) return <div className={`${ui.card} space-y-3`}><h2 className={ui.subtitle}>Content unavailable</h2><p>It may have been deleted or made private. You can still dismiss an open report from the reports list.</p><Link className={ui.secondary} href="/admin/reports">View reports</Link></div>;
    return <LoadProblem error={error} returnTo={path} />;
  }
  return <div className="space-y-5"><ContentPreview content={content} type={type as ContentType} /><section className={`${ui.card} space-y-3`}><h2 className={ui.subtitle}>Moderation actions</h2><p className={ui.muted}>Hiding or deleting content also resolves all open reports about it. Each action is recorded in the audit log.</p><ModerationActions contentType={type as ContentType} contentId={id} hidden={content.isHidden} /></section></div>;
}
