import Link from "next/link";
import { ui } from "@/features/platform/ui";
import { dateTime, money, readable } from "./format";
import type { ContentImage, ContentType, ModerationContent } from "./types";

function Images({ images }: { images?: ContentImage[] }) {
  const safe = images?.filter((image) => /^\/api\/(post-images|activity-images)\/[a-z\d_.-]+$/i.test(image.url)) ?? [];
  if (!safe.length) return null;
  return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{safe.map((image, index) => <a key={image.id} href={image.url} target="_blank" rel="noopener noreferrer" className="block rounded-lg border border-slate-200 p-2">
    {/* Cookie-authenticated media is served by the existing same-origin rewrite. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src={image.url} alt={`Content attachment ${index + 1}`} className="max-h-80 w-full rounded object-contain" loading="lazy" />
    <span className={ui.muted}>Open attachment {index + 1}</span>
  </a>)}</div>;
}

export function ContentPreview({ content, type }: { content: ModerationContent; type: ContentType }) {
  return <article className={`${ui.card} space-y-5`}>
    <div className="space-y-2"><h2 className={ui.subtitle}>{content.title || readable(type)}</h2><div className="flex flex-wrap gap-2"><span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-800">{content.isHidden ? "Hidden" : "Not hidden"}</span>{(content.status || content.visibility) && <span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-800">{readable(content.status || content.visibility || "")}</span>}</div></div>
    <dl className="grid gap-3 text-sm sm:grid-cols-2">
      <div><dt className={ui.muted}>Content ID</dt><dd className="break-all">{content.id}</dd></div>
      {(content.author || content.authorId) && <div><dt className={ui.muted}>Author</dt><dd className="break-all">{content.author?.name ?? content.authorId}</dd></div>}
      <div><dt className={ui.muted}>Created</dt><dd>{dateTime(content.createdAt)}</dd></div><div><dt className={ui.muted}>Updated</dt><dd>{dateTime(content.updatedAt)}</dd></div>
      {content.hotelId && <div><dt className={ui.muted}>Hotel ID</dt><dd className="break-all">{content.hotelId}</dd></div>}
    </dl>
    {content.postId && <Link className={ui.secondary} href={`/admin/content/post/${content.postId}`}>Inspect parent post</Link>}
    {content.rating !== undefined && <p className="font-medium">Rating: {content.rating} out of 5</p>}
    {(content.body || content.comment) && <p className="whitespace-pre-wrap break-words leading-relaxed">{content.body || content.comment}</p>}
    {type === "review" && !content.comment && <p className={ui.muted}>No written review.</p>}
    {content.tags?.length ? <p className={ui.muted}>Tags: {content.tags.join(", ")}</p> : null}
    <Images images={content.images} />
    {content.moderatorReply && <section className="rounded-lg border-l-4 border-blue-600 bg-blue-50 p-4 text-slate-900"><h3 className="font-semibold">Hotel moderator reply</h3><p className="mt-2 whitespace-pre-wrap break-words">{content.moderatorReply}</p>{content.moderatorRepliedAt && <p className="mt-2 text-sm">{dateTime(content.moderatorRepliedAt)}</p>}</section>}
    {type === "itinerary" && <section className="space-y-5">
      <p>{content.startDate} to {content.endDate || "no days added"} · {content.countries?.join(", ")}</p>
      {content.clonedFrom && <p className={ui.muted}>Cloned from an itinerary by {content.clonedFrom.authorName}.</p>}
      {!content.days?.length && <p className={ui.muted}>No itinerary days.</p>}
      {content.days?.map((day) => <section key={day.id} className="space-y-4 border-t border-slate-200 pt-4">
        <div><h3 className="text-lg font-semibold">Day {day.dayNumber} · {day.date}</h3><p className={ui.muted}>City: {day.cityId}</p></div>
        {day.notes && <p className="whitespace-pre-wrap break-words">{day.notes}</p>}
        {day.activities.map((activity) => <section key={activity.id} className="space-y-2 rounded-lg border border-slate-200 p-4"><h4 className="font-medium">{activity.time ? `${activity.time} · ` : ""}{activity.name}</h4><p className="whitespace-pre-wrap break-words">{activity.description}</p>{activity.cost && <p className={ui.muted}>{money(activity.cost.amount, activity.cost.currency)}</p>}<Images images={activity.images} /></section>)}
        {!!day.budgetEntries.length && <div><h4 className="font-medium">Budget entries</h4><ul className="mt-2 space-y-2">{day.budgetEntries.map((entry) => <li key={entry.id} className="break-words">{readable(entry.category)} · {money(entry.amount, entry.currency)}{entry.note ? ` · ${entry.note}` : ""}</li>)}</ul></div>}
        {!!day.transportCosts.length && <div><h4 className="font-medium">Transport</h4><ul className="mt-2 space-y-2">{day.transportCosts.map((entry) => <li key={entry.id} className="break-words">{readable(entry.mode)} · {entry.fromCityId} to {entry.toCityId} · {money(entry.amount, entry.currency)}{entry.note ? ` · ${entry.note}` : ""}</li>)}</ul></div>}
      </section>)}
    </section>}
  </article>;
}
