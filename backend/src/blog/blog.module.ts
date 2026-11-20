import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';

import {
  Itinerary,
  ItinerarySchema,
} from '../itineraries/schemas/itinerary.schema';
import { NotificationsModule } from '../notifications/notifications.module';
import { UsersModule } from '../users/users.module';
import { BlogAuthGuard, RegisteredUserGuard } from './auth/blog-auth.guard';
import { AuthorsService } from './authors.service';
import { BlogNotificationsService } from './blog-notifications.service';
import {
  AuthorsController,
  CommentsController,
  PostImageFilesController,
  TagsController,
} from './blog-routes.controller';
import { CommentsService } from './comments.service';
import { LikesService } from './likes.service';
import { PostAccessService } from './post-access.service';
import { PostImagesService } from './post-images.service';
import { PostsController } from './posts.controller';
import { PostsService } from './posts.service';
import { PostComment, PostCommentSchema } from './schemas/post-comment.schema';
import { PostLike, PostLikeSchema } from './schemas/post-like.schema';
import { Post, PostSchema } from './schemas/post.schema';
import { PostImageStorageService } from './storage/post-image-storage.service';

/**
 * Blog and community (BLG-01..BLG-13, GEN-08 for post images).
 *
 * Reporting (GEN-09) and admin hiding/deleting (GEN-10) are handled by the
 * admin module, through the hooks PostsService and CommentsService export
 * (setHidden, adminRemove, isPubliclyVisible).
 */
@Module({
  imports: [
    // Read-only use of the User model (author name, status, join date).
    UsersModule,
    // In-app notifications for comments, likes and moderation (section 6.7).
    NotificationsModule,
    // Same secret as the login endpoint, so its cookies can be verified.
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');
        if (!secret) {
          throw new Error('JWT_SECRET is not configured');
        }
        return { secret };
      },
    }),
    MongooseModule.forFeature([
      { name: Post.name, schema: PostSchema },
      { name: PostComment.name, schema: PostCommentSchema },
      { name: PostLike.name, schema: PostLikeSchema },
      // Read-only: public itineraries on the author page (BLG-12) and
      // attached itineraries (BLG-13). Same schema object as the itineraries
      // module, so Mongoose reuses the one model.
      { name: Itinerary.name, schema: ItinerarySchema },
    ]),
  ],
  controllers: [
    PostsController,
    CommentsController,
    TagsController,
    AuthorsController,
    PostImageFilesController,
  ],
  providers: [
    PostsService,
    CommentsService,
    LikesService,
    PostImagesService,
    AuthorsService,
    PostAccessService,
    PostImageStorageService,
    BlogNotificationsService,
    BlogAuthGuard,
    RegisteredUserGuard,
  ],
  // GEN-09 / GEN-10: the admin moderation flow hides and deletes posts and
  // comments through these services, so counts, comments, likes and image
  // files stay consistent.
  exports: [CommentsService, PostsService],
})
export class BlogModule {}
