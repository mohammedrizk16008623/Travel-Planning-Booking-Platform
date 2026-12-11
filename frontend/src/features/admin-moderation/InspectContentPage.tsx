import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ApiError } from "@/features/platform/errors";
import { requireUser, serverApi } from "@/features/platform/server";
import { Loading, LoadProblem } from "./components";
import { ContentPreview } from "./ContentPreview";
import { contentPath, isContentId, isContentType } from "./format";
import { ModerationActions } from "./ModerationActions";
import type { ModerationContent } from "./types";
import { ui } from "./ui";

type Params = Promise<{ type: string; id: string }>;

export default function InspectContentPage({ params }: { params: Params }) {
  return (
    <main className={`${ui.page} space-y-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={ui.title}>Content review</h1>
        <Link className={ui.secondary} href="/admin/reports">Back to reports</Link>
      </div>
      <Suspense fallback={<Loading label="Loading content…" />}>
        <Content params={params} />
      </Suspense>
    </main>
  );
}

async function Content({ params }: { params: Params }) {
  const { type, id } = await params;
  if (!isContentType(type) || !isContentId(id)) notFound();

  const path = contentPath(type, id);
  await requireUser(path, ["admin"]);

  let content: ModerationContent;
  try {
    content = await serverApi<ModerationContent>(path);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <div className={`${ui.card} space-y-3`}>
          <h2 className={ui.subtitle}>Content unavailable</h2>
          <p>You can dismiss an open report from the reports list.</p>
          <Link className={ui.secondary} href="/admin/reports">View reports</Link>
        </div>
      );
    }
    return <LoadProblem error={error} returnTo={path} />;
  }

  return (
    <div className="space-y-5">
      <ContentPreview content={content} type={type} />
      <section className={`${ui.card} space-y-3`}>
        <h2 className={ui.subtitle}>Moderation actions</h2>
        <p className={ui.muted}>Hiding or deleting this item resolves its open reports and records the action in the audit log.</p>
        <ModerationActions contentType={type} contentId={id} hidden={content.isHidden} />
      </section>
    </div>
  );
}