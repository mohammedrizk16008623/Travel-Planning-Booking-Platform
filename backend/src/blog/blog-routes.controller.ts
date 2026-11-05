import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  Patch,
  Query,
  Req,
  StreamableFile,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';

import {
  ACCESS_TOKEN_COOKIE,
  BlogAuthGuard,
  CurrentBlogUser,
  RegisteredUserGuard,
} from './auth/blog-auth.guard';
import type { BlogUser } from './auth/blog-auth.guard';
import { AuthorsService } from './authors.service';
import { CommentsService } from './comments.service';
import { ParseObjectIdPipe, ParseTagPipe } from './common/validation';
import { CommentDto } from './dto/comment.dto';
import { AuthorQueryDto, PageQueryDto } from './dto/query.dto';
import { PostImagesService } from './post-images.service';
import { POST_IMAGE_ROUTE } from './post-view';
import { PostsService } from './posts.service';
import { PostImageStorageService } from './storage/post-image-storage.service';

/** BLG-07: edit or delete your own comment. */
@ApiTags('Blog comments')
@ApiCookieAuth(ACCESS_TOKEN_COOKIE)
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@ApiForbiddenResponse({ description: 'Account suspended or not a user' })
@UseGuards(BlogAuthGuard, RegisteredUserGuard)
@Controller('api/comments')
export class CommentsController {
  constructor(private readonly commentsService: CommentsService) {}

  @Patch(':id')
  @ApiOperation({
    summary: 'Edit my comment (BLG-07)',
    description: 'Non-empty, max 500 characters.',
  })
  @ApiOkResponse({ description: 'The updated comment' })
  @ApiBadRequestResponse({ description: 'Empty or too long' })
  @ApiNotFoundResponse({ description: 'Not found or not yours' })
  update(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: CommentDto,
  ) {
    return this.commentsService.update(user, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete my comment (BLG-07)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiNotFoundResponse({ description: 'Not found or not yours' })
  remove(
    @CurrentBlogUser() user: BlogUser,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.commentsService.remove(user, id);
  }
}

/** BLG-08: tags are clickable and list their posts. */
@ApiTags('Blog posts')
@Controller('api/tags')
export class TagsController {
  constructor(private readonly postsService: PostsService) {}

  @Get(':tag/posts')
  @ApiOperation({
    summary: 'Published posts with a tag (BLG-08) — no login needed',
    description:
      'Case-insensitive; a leading # is ignored. Newest first, 10 per page.',
  })
  @ApiOkResponse({ description: 'A page of post summaries' })
  @ApiBadRequestResponse({ description: 'Tag empty or longer than 30 chars' })
  listByTag(
    @Param('tag', ParseTagPipe) tag: string,
    @Query() query: PageQueryDto,
  ) {
    return this.postsService.listByTag(tag, query.page ?? 1);
  }
}

/** BLG-12: public author page. */
@ApiTags('Blog authors')
@Controller('api/authors')
export class AuthorsController {
  constructor(private readonly authorsService: AuthorsService) {}

  @Get(':id')
  @ApiOperation({
    summary: 'Public author page (BLG-12) — no login needed',
    description:
      'Name, join date, published posts and public itineraries, each 10 per page (postsPage, itinerariesPage).',
  })
  @ApiOkResponse({ description: 'The author page' })
  @ApiNotFoundResponse({ description: 'No such author' })
  getAuthor(
    @Param('id', ParseObjectIdPipe) id: string,
    @Query() query: AuthorQueryDto,
  ) {
    return this.authorsService.getAuthorPage(id, query);
  }
}

/**
 * GEN-08: post images are "stored on the server and served by URL".
 *
 * Login is OPTIONAL: images of published posts are served to anyone; images
 * of drafts or hidden posts only to the author (or an admin). Not allowed and
 * not found both give 404. `no-store` makes unpublishing take effect
 * immediately, even for people who loaded the image earlier.
 */
@ApiTags('Blog posts')
@Controller(POST_IMAGE_ROUTE)
export class PostImageFilesController {
  constructor(
    private readonly storage: PostImageStorageService,
    private readonly images: PostImagesService,
    private readonly auth: BlogAuthGuard,
  ) {}

  @Get(':fileName')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Get a post image by its URL (GEN-08)',
    description:
      'Published posts: anyone. Drafts or hidden posts: only the author (or an admin), with the login cookie.',
  })
  @ApiProduces('image/jpeg', 'image/png')
  @ApiOkResponse({ description: 'The image file' })
  @ApiNotFoundResponse({ description: 'No such image, or not allowed' })
  async getImage(
    @Param('fileName') fileName: string,
    @Req() request: Request,
  ): Promise<StreamableFile> {
    const allowed = await this.images.canView(fileName, () =>
      this.auth.identify(request),
    );
    const image = allowed ? await this.storage.open(fileName) : null;
    if (!image) {
      throw new NotFoundException('Image not found');
    }
    return new StreamableFile(image.stream, {
      type: image.mimeType,
      disposition: 'inline',
    });
  }
}
