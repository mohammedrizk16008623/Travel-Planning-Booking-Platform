import Link from "next/link";
import { contentPath, dateTime, money, readable } from "./format";
import type { ContentImage, ContentType, ModerationContent } from "./types";
import { ui } from "./ui";

function Attachments({ images = [] }: { images?: ContentImage[] }) {
  const attachments = images.filter(({ url }) =>
    /^\/api\/(post-images|activity-images)\/[a-z\d_.-]+$/i.test(url),
  );
  if (!attachments.length) return null;

  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {attachments.map((image, index) => (
        <li key={image.id}>
          <a href={image.url} target="_blank" rel="noopener noreferrer" className="block border border-navy/20 p-2">
            {/* The backend serves these images through the same-origin API rewrite. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image.url} alt={`Content attachment ${index + 1}`}
              className="max-h-80 w-full object-contain" loading="lazy" />
            <span className={ui.muted}>Open attachment {index + 1}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function ContentPreview({ content, type }: { content: ModerationContent; type: ContentType }) {
  const state = content.status || content.visibility;
  const author = content.author?.name ?? content.authorId;

  return (
    <article className={`${ui.card} min-w-0 space-y-5`}>
      <div>
        <h2 className={`${ui.subtitle} break-words`}>{content.title || readable(type)}</h2>
        <p className={ui.muted}>
          {content.isHidden ? "Hidden" : "Not hidden"}{state && ` · ${readable(state)}`}
        </p>
      </div>
      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div><dt className={ui.muted}>Content ID</dt><dd className="break-all">{content.id}</dd></div>
        {author && <div><dt className={ui.muted}>Author</dt><dd className="break-words">{author}</dd></div>}
        <div><dt className={ui.muted}>Created</dt><dd>{dateTime(content.createdAt)}</dd></div>
        <div><dt className={ui.muted}>Updated</dt><dd>{dateTime(content.updatedAt)}</dd></div>
        {content.hotelId && (
          <div><dt className={ui.muted}>Hotel ID</dt><dd className="break-all">{content.hotelId}</dd></div>
        )}
      </dl>
      {content.postId && (
        <Link className={ui.secondary} href={contentPath("post", content.postId)}>Inspect parent post</Link>
      )}
      {content.rating !== undefined && <p>Rating: {content.rating} out of 5</p>}
      {(content.body || content.comment) && (
        <p className="whitespace-pre-wrap break-words leading-relaxed">{content.body || content.comment}</p>
      )}
      {type === "review" && !content.comment && <p className={ui.muted}>No written review.</p>}
      {content.tags?.length ? <p className={`${ui.muted} break-words`}>Tags: {content.tags.join(", ")}</p> : null}
      <Attachments images={content.images} />
      {content.moderatorReply && (
        <section className="border border-navy/20 p-4">
          <h3 className={ui.subtitle}>Hotel moderator reply</h3>
          <p className="whitespace-pre-wrap break-words">{content.moderatorReply}</p>
          {content.moderatorRepliedAt && <p className={ui.muted}>{dateTime(content.moderatorRepliedAt)}</p>}
        </section>
      )}
      {type === "itinerary" && (
        <section className="space-y-4">
          <p>{content.startDate} to {content.endDate || "no end date"} · {content.countries?.join(", ")}</p>
          {content.clonedFrom && (
            <p className={ui.muted}>Cloned from an itinerary by {content.clonedFrom.authorName}.</p>
          )}
          {!content.days?.length && <p className={ui.muted}>No itinerary days.</p>}
          {content.days?.map((day) => (
            <section key={day.id} className="space-y-3 border-t border-navy/20 pt-4">
              <h3 className={ui.subtitle}>Day {day.dayNumber} · {day.date}</h3>
              <p className={ui.muted}>City: {day.cityId}</p>
              {day.notes && <p className="whitespace-pre-wrap break-words">{day.notes}</p>}
              {day.activities.map((activity) => (
                <div key={activity.id} className="space-y-2 border border-navy/20 p-3">
                  <h4 className="font-semibold break-words">
                    {activity.time && `${activity.time} · `}{activity.name}
                  </h4>
                  <p className="whitespace-pre-wrap break-words">{activity.description}</p>
                  {activity.cost && <p className={ui.muted}>{money(activity.cost.amount, activity.cost.currency)}</p>}
                  <Attachments images={activity.images} />
                </div>
              ))}
              {day.budgetEntries.length > 0 && (
                <div>
                  <h4 className="font-semibold">Budget entries</h4>
                  <ul>
                    {day.budgetEntries.map((entry) => (
                      <li key={entry.id} className="break-words">
                        {readable(entry.category)} · {money(entry.amount, entry.currency)}
                        {entry.note && ` · ${entry.note}`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {day.transportCosts.length > 0 && (
                <div>
                  <h4 className="font-semibold">Transport</h4>
                  <ul>
                    {day.transportCosts.map((entry) => (
                      <li key={entry.id} className="break-words">
                        {readable(entry.mode)} · {entry.fromCityId} to {entry.toCityId} · {money(entry.amount, entry.currency)}
                        {entry.note && ` · ${entry.note}`}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ))}
        </section>
      )}
    </article>
  );
}