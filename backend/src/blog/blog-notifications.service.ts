import { Injectable, Logger } from '@nestjs/common';
import { Types } from 'mongoose';

import {
  NotificationInput,
  NotificationsService,
  NotifyOptions,
} from '../notifications/notifications.service';
import type { BlogUser } from './auth/blog-auth.guard';

/** The blog's notification types (the `type` field the frontend sees). */
export enum BlogNotificationType {
  /** BLG-05: someone commented on your post. */
  COMMENT = 'blog_comment',
  /** BLG-06: someone liked your post. */
  LIKE = 'blog_like',
  /** GEN-10: a moderator hid your comment. */
  COMMENT_HIDDEN = 'blog_comment_hidden',
  /** GEN-10: a moderator made your comment visible again. */
  COMMENT_UNHIDDEN = 'blog_comment_unhidden',
}

/** Long titles are shortened in the notification text. */
const MAX_TITLE_IN_MESSAGE = 80;

interface NotifiedPost {
  _id: Types.ObjectId;
  authorId: Types.ObjectId;
  title: string;
}

interface NotifiedComment {
  _id: Types.ObjectId;
  postId: Types.ObjectId;
  authorId: Types.ObjectId;
}

function quoted(title: string): string {
  return title.length > MAX_TITLE_IN_MESSAGE
    ? `"${title.slice(0, MAX_TITLE_IN_MESSAGE - 1)}…"`
    : `"${title}"`;
}

/**
 * In-app notifications for blog events (section 6.7), sent through the
 * shared NotificationsService.
 *
 * Sent only after the comment / like / moderation change has been saved,
 * and never for your own actions. A notification failure is logged and
 * never fails or undoes the action itself.
 */
@Injectable()
export class BlogNotificationsService {
  private readonly logger = new Logger(BlogNotificationsService.name);

  constructor(private readonly notifications: NotificationsService) {}

  /** BLG-05: tell the post's author about a new comment. */
  async commentAdded(
    post: NotifiedPost,
    commentId: Types.ObjectId,
    commenter: BlogUser,
  ): Promise<void> {
    await this.send(post.authorId, commenter.userId, {
      type: BlogNotificationType.COMMENT,
      title: 'New comment on your post',
      message: `${commenter.name} commented on ${quoted(post.title)}.`,
      data: {
        postId: post._id.toString(),
        commentId: commentId.toString(),
        actorId: commenter.userId,
      },
    });
  }

  /**
   * BLG-06: tell the post's author about a like. One notification per
   * person and post, so unliking and liking again does not repeat it.
   */
  async postLiked(post: NotifiedPost, liker: BlogUser): Promise<void> {
    await this.send(
      post.authorId,
      liker.userId,
      {
        type: BlogNotificationType.LIKE,
        title: 'New like on your post',
        message: `${liker.name} liked ${quoted(post.title)}.`,
        data: { postId: post._id.toString(), actorId: liker.userId },
      },
      { dedupeKey: `blog_like:${post._id.toString()}:${liker.userId}` },
    );
  }

  /** GEN-10: tell a comment's author that a moderator hid or restored it. */
  async commentModerated(
    comment: NotifiedComment,
    isHidden: boolean,
  ): Promise<void> {
    await this.send(comment.authorId, null, {
      type: isHidden
        ? BlogNotificationType.COMMENT_HIDDEN
        : BlogNotificationType.COMMENT_UNHIDDEN,
      title: isHidden
        ? 'Your comment was hidden'
        : 'Your comment is visible again',
      message: isHidden
        ? 'A moderator hid one of your comments. Only you and admins can see it now.'
        : 'A moderator made one of your comments visible again.',
      data: {
        postId: comment.postId.toString(),
        commentId: comment._id.toString(),
      },
    });
  }

  private async send(
    recipientId: Types.ObjectId,
    actorId: string | null,
    notification: NotificationInput,
    options?: NotifyOptions,
  ): Promise<void> {
    try {
      const recipient = recipientId.toString();
      if (recipient === actorId) {
        return; // Never notify people about their own actions.
      }
      await this.notifications.notify(recipient, notification, options);
    } catch (error) {
      this.logger.warn(
        `Could not send ${notification.type} notification: ${String(error)}`,
      );
    }
  }
}
