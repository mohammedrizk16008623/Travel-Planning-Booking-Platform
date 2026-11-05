import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';

import type { UploadedImageFile } from '../itineraries/storage/uploaded-image-file';
import {
  ACCESS_TOKEN_COOKIE,
  BlogAuthGuard,
  CurrentBlogUser,
  RegisteredUserGuard,
} from './auth/blog-auth.guard';
import type { BlogUser } from './auth/blog-auth.guard';
import { CommentsService } from './comments.service';
import { ParseObjectIdPipe } from './common/validation';
import { CommentDto } from './dto/comment.dto';
import {
  AttachItineraryDto,
  CreatePostDto,
  UpdatePostDto,
} from './dto/post.dto';
import {
  ListPostsQueryDto,
  MyPostsQueryDto,
  PostDetailQueryDto,
} from './dto/query.dto';
import { LikesService } from './likes.service';
import { PostImagesService } from './post-images.service';
import { PostsService } from './posts.service';

/** GEN-08: 5 MB per image. Larger uploads are cut off with 413. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/**
 * Blog posts (BLG-01..BLG-10, BLG-13).
 *
 * Browsing and reading are open to guests, so there is no class-level guard:
 * each write route has its own. Route order matters: `mine` is declared
 * before `:id`, otherwise "mine" would be read as a post id.
 */
@ApiTags('Blog posts')
@Controller('api/posts')
export class PostsController {
  constructor(
    private readonly postsService: PostsService,
    private readonly commentsService: CommentsService,
    private readonly likesService: LikesService,
    private readonly imagesService: PostImagesService,
    private readonly auth: BlogAuthGuard,
  ) {}

  @Post()
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Create a post (BLG-01)',
    description:
      'title and body are required; tags (max 5, 30 chars each) optional; status "draft" (default) or "published". Add images afterwards with POST /api/posts/:id/images.',
  })
  @ApiCreatedResponse({ description: 'The created post' })
  @ApiBadRequestResponse({ description: 'Validation failed' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  create(@CurrentBlogUser() user: BlogUser, @Body() dto: CreatePostDto) {
    return this.postsService.create(user, dto);
  }

  @Get()
  @ApiOperation({
    summary:
      'Browse and search published posts (BLG-02, BLG-09, BLG-11) — no login',
    description:
      'Filter by tag; q searches title, tags and author name. Search results are ordered by likes + comments (newest first on ties). 10 per page. Empty "items" means no results.',
  })
  @ApiOkResponse({ description: 'A page of post summaries' })
  @ApiBadRequestResponse({ description: 'Invalid query' })
  list(@Query() query: ListPostsQueryDto) {
    return this.postsService.list(query);
  }

  @Get('mine')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'List my posts, drafts included (BLG-03)',
    description:
      'Title, status, date, like count and comment count. Newest first, 10 per page.',
  })
  @ApiOkResponse({ description: 'A page of my posts' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  findMine(@CurrentBlogUser() user: BlogUser, @Query() query: MyPostsQueryDto) {
    return this.postsService.findMine(user, query);
  }

  @Get(':id')
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Read a post (BLG-02) — no login needed for published posts',
    description:
      'Title, author, date, body, tags, images, like count and comments (oldest first, 10 per page via commentsPage). Drafts and hidden posts are visible only to their author (and admins).',
  })
  @ApiOkResponse({ description: 'The post with a page of comments' })
  @ApiNotFoundResponse({ description: 'Not found, draft or hidden' })
  async findOne(
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: PostDetailQueryDto,
    @Req() request: Request,
  ) {
    const viewer = await this.auth.identify(request);
    return this.postsService.findOne(id, viewer, query.commentsPage ?? 1);
  }

  @Patch(':id')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Edit my post: title, body, tags, status (BLG-04, BLG-08)',
    description:
      'Omitted fields are unchanged. tags replaces the whole list. status "draft" unpublishes the post.',
  })
  @ApiOkResponse({ description: 'The updated post' })
  @ApiBadRequestResponse({ description: 'Validation failed or empty body' })
  @ApiNotFoundResponse({ description: 'Not found or not yours' })
  @ApiConflictResponse({ description: 'Edited by another request meanwhile' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  update(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdatePostDto,
  ) {
    return this.postsService.update(user, id, dto);
  }

  @Delete(':id')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Delete my post (BLG-04)',
    description: 'Also deletes its comments, likes and images.',
  })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'Not found or not yours' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  remove(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.postsService.remove(user, id);
  }

  @Post(':id/comments')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Comment on a published post (BLG-05)',
    description: 'Non-empty, max 500 characters.',
  })
  @ApiCreatedResponse({ description: 'The created comment' })
  @ApiBadRequestResponse({
    description: 'Empty or too long, or the post is not published',
  })
  @ApiNotFoundResponse({ description: 'Post not found' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  addComment(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CommentDto,
  ) {
    return this.commentsService.create(user, id, dto);
  }

  @Post(':id/like')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Like a published post, once (BLG-06)' })
  @ApiCreatedResponse({ description: '{ postId, liked: true, likeCount }' })
  @ApiBadRequestResponse({ description: 'The post is not published' })
  @ApiNotFoundResponse({ description: 'Post not found' })
  @ApiConflictResponse({ description: 'You already liked this post' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  like(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.likesService.like(user, id);
  }

  @Delete(':id/like')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Remove my like (BLG-06)' })
  @ApiOkResponse({ description: '{ postId, liked: false, likeCount }' })
  @ApiNotFoundResponse({ description: 'Post not found, or not liked by you' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  unlike(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.likesService.unlike(user, id);
  }

  @Post(':id/images')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: MAX_IMAGE_BYTES, files: 1 },
    }),
  )
  @ApiOperation({
    summary: 'Attach an image to my post (BLG-10, GEN-08)',
    description:
      'multipart/form-data with one file in the field "image". JPG or PNG (checked from the file content), max 5 MB, max 5 images per post.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['image'],
      properties: { image: { type: 'string', format: 'binary' } },
    },
  })
  @ApiCreatedResponse({ description: 'The post id with all its images' })
  @ApiBadRequestResponse({
    description: 'No file, empty file, wrong field, or not a JPG/PNG',
  })
  @ApiPayloadTooLargeResponse({ description: 'File larger than 5 MB' })
  @ApiNotFoundResponse({ description: 'Not found or not yours' })
  @ApiConflictResponse({ description: 'Already 5 images' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  addImage(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @UploadedFile() file: UploadedImageFile | undefined,
  ) {
    return this.imagesService.addImage(user, id, file);
  }

  @Delete(':id/images/:imageId')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Remove an image from my post (BLG-10)' })
  @ApiOkResponse({ description: 'The post id with its remaining images' })
  @ApiNotFoundResponse({ description: 'Post or image not found' })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  removeImage(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Param('imageId', ParseObjectIdPipe) imageId: string,
  ) {
    return this.imagesService.removeImage(user, id, imageId);
  }

  @Patch(':id/itinerary')
  @UseGuards(BlogAuthGuard, RegisteredUserGuard)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Attach one of my itineraries to my post (BLG-13, optional)',
    description:
      '{ "itineraryId": "<id>" } attaches, { "itineraryId": null } detaches. Readers see it only while the itinerary is public.',
  })
  @ApiOkResponse({ description: 'The updated post' })
  @ApiBadRequestResponse({ description: 'Invalid id' })
  @ApiNotFoundResponse({
    description: 'Post or itinerary not found / not yours',
  })
  @ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
  @ApiForbiddenResponse({ description: 'Account suspended or not a user' })
  attachItinerary(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: AttachItineraryDto,
  ) {
    return this.postsService.attachItinerary(user, id, dto);
  }
}
