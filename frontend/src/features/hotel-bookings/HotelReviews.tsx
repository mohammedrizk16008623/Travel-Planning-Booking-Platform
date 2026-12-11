import { Pagination } from "@/features/blog/components/Pagination";
import { errorMessage } from "@/features/platform/errors";
import { serverApi } from "@/features/platform/server";
import { contrailUi as ui } from "@/features/platform/contrail-ui";
import type { User } from "@/features/platform/types";
import { ReplyForm } from "./ReplyForm";

import type { HotelReviewList } from "./types";

export async function HotelReviews({ hotelId, page }: { hotelId: string; page: number }) {
  let data: HotelReviewList;
  try {
    data = await serverApi<HotelReviewList>(`/hotels/${encodeURIComponent(hotelId)}/reviews?page=${page}`);
  } catch (error) {
    return <p role="alert" className={ui.error}>{errorMessage(error)}</p>;
  }

// Guests who are not logged in simply don't get the reply box.
  const isModerator = await serverApi<User>("/auth/me")
    .then((user) => user.role === "hotel_moderator")
    .catch(() => false);

  if (data.ratingsCount === 0) {
    return <p className={ui.card}>No reviews yet. Guests can add one after their stay.</p>;
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-lg font-semibold">
        {data.averageRating} out of 5 · {data.ratingsCount} ratings
      </p>

      {data.items.map((review) => (
        <article key={review.id} className={ui.card}>
          <p className="font-semibold">{review.reviewerName} · {review.rating}/5</p>
          <p className={ui.muted}>{review.createdAt.slice(0, 10)}</p>
          {review.comment && <p className="mt-2">{review.comment}</p>}
          {review.moderatorReply && (
            <p className={`${ui.muted} mt-3`}>Hotel reply: {review.moderatorReply}</p>
          )}
        {isModerator && !review.moderatorReply && <ReplyForm reviewId={review.id} />}
        </article>
      ))}

      <Pagination basePath={`/hotels/${hotelId}/reviews`} page={data.meta.page} totalPages={data.meta.totalPages} />
    </div>
  );
}