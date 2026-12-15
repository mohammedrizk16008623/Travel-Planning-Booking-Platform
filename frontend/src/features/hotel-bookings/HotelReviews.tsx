import { Pagination } from "@/features/blog/components/Pagination";
import { ReportButton } from "@/features/blog/components/ReportButton";
import { errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
import { ui } from "@/features/hotels/ui";
import type { User } from "@/features/platform/types";
import { ModerateLink } from "@/features/blog/components/ModerateLink";
import { shortDate } from "@/features/hotels/format";
import { ReplyForm } from "./ReplyForm";

import type { HotelReviewList } from "./types";

export async function HotelReviews({ hotelId, page, canReply, viewer }: {
  hotelId: string;
  page: number;
  /** HTL-26: only this hotel's own moderator can reply */
  canReply: boolean;
  viewer: User | null;
}) {
  let data: HotelReviewList;
  try {
    data = await serverApi<HotelReviewList>(`/hotels/${encodeURIComponent(hotelId)}/reviews?page=${page}`);
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }

  if (data.ratingsCount === 0) {
    return <p className={ui.card}>No reviews yet. Guests can add one after their stay.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-lg font-semibold">
        {data.averageRating} out of 5 from {data.ratingsCount} {data.ratingsCount === 1 ? "rating" : "ratings"}
      </p>

      {data.items.map((review) => (
        <article key={review.id} className={ui.card}>
          <p className="font-semibold">{review.reviewerName} · {review.rating}/5</p>
          <p className={ui.muted}>{shortDate(review.createdAt)}</p>
          {review.comment && <p className="mt-2">{review.comment}</p>}
          {review.moderatorReply && (
            <p className={`${ui.muted} mt-3`}>Hotel reply: {review.moderatorReply}</p>
          )}
          {canReply && !review.moderatorReply && <ReplyForm reviewId={review.id} />}
          {/* GEN-09: travellers can report a review to the admins */}
          {viewer?.role === "user" && (
            <div className="mt-2">
              <ReportButton contentType="review" contentId={review.id} />
            </div>
          )}
          {viewer?.role === "admin" && (
            <div className="mt-2">
              <ModerateLink contentType="review" contentId={review.id} />
            </div>
          )}
        </article>
      ))}

      <Pagination basePath={`/hotels/${hotelId}/reviews`} page={data.meta.page} totalPages={data.meta.totalPages} />
    </div>
  );
}