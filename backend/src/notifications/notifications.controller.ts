import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { PassiveSession } from '../auth/decorators/passive-session.decorator';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ParseObjectIdPipe } from '../itineraries/common/parse-object-id.pipe';
import { NotificationQueryDto } from './dto/notification-query.dto';
import { NotificationsService } from './notifications.service';

/**
 * The logged-in user's in-app notifications (section 6.7). Open to every
 * role: users, moderators and admins all receive notifications.
 * Login is checked by the team's shared JwtAuthGuard.
 */
@ApiTags('Notifications')
@ApiCookieAuth('access_token')
@ApiUnauthorizedResponse({ description: 'Not logged in or session expired' })
@UseGuards(JwtAuthGuard)
@Controller('api/notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List my notifications, newest first (GEN-01)' })
  @ApiOkResponse({
    description:
      '{ items, page, pageSize, total, totalPages, unreadCount }, 10 per page',
  })
  @ApiBadRequestResponse({ description: 'Invalid page or unread value' })
  list(
    @Req() request: AuthenticatedRequest,
    @Query() query: NotificationQueryDto,
  ) {
    return this.notifications.list(
      this.userId(request),
      query.page,
      query.unread,
    );
  }

  @Get('unread-count')
  // ACC-06: the navbar bell polls this; polling is not activity
  @PassiveSession()
  @ApiOperation({ summary: 'How many of my notifications are unread (GEN-01)' })
  @ApiOkResponse({ description: '{ unreadCount }' })
  unreadCount(@Req() request: AuthenticatedRequest) {
    return this.notifications.unreadCount(this.userId(request));
  }

  @Patch('read-all')
  @ApiOperation({ summary: 'Mark all my notifications as read (GEN-01)' })
  @ApiOkResponse({ description: '{ updated }: how many were unread' })
  markAllRead(@Req() request: AuthenticatedRequest) {
    return this.notifications.markAllRead(this.userId(request));
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one of my notifications as read (GEN-01)' })
  @ApiOkResponse({ description: 'The notification' })
  @ApiBadRequestResponse({ description: 'Invalid id format' })
  @ApiNotFoundResponse({ description: 'Notification not found' })
  markRead(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseObjectIdPipe) id: string,
  ) {
    return this.notifications.markRead(this.userId(request), id);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete one of my notifications (GEN-01)' })
  @ApiNoContentResponse({ description: 'Deleted' })
  @ApiBadRequestResponse({ description: 'Invalid id format' })
  @ApiNotFoundResponse({ description: 'Notification not found' })
  async remove(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<void> {
    await this.notifications.remove(this.userId(request), id);
  }

  /** Set by JwtAuthGuard, which has already rejected guests. */
  private userId(request: AuthenticatedRequest): string {
    return request.user!.userId;
  }
}
