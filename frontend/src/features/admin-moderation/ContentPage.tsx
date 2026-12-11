import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/features/platform/server";
import { Loading } from "./components";
import { ContentLookup } from "./ContentLookup";
import { ui } from "./ui";

export default function ContentPage() {
  return (
    <main className={`${ui.page} space-y-6`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className={ui.title}>Inspect content</h1>
        <Link className={ui.secondary} href="/admin/reports">Back to reports</Link>
      </div>
      <Suspense fallback={<Loading />}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  await requireUser("/admin/content", ["admin"]);
  return <ContentLookup />;
}