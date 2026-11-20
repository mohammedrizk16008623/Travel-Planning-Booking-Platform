import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';

import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/schemas/user.schema';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AnalyticsQueryDto } from './dto/analytics-query.dto';

@ApiTags('Admin analytics')
@ApiCookieAuth('access_token')
@ApiUnauthorizedResponse({ description: 'Not logged in' })
@ApiForbiddenResponse({ description: 'Not an admin' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
@Controller('api/admin/analytics')
export class AdminAnalyticsController {
  constructor(private readonly analytics: AdminAnalyticsService) {}

  @Get('providers')
  @ApiOperation({
    summary: 'Bookings and revenue per provider over a period (BON-01)',
    description:
      'Optional bonus. For each airline and hotel: paid bookings in the period (counted by payment date), how many were later cancelled, gross revenue, refunds and net revenue, sorted by net revenue. Includes platform totals. Amounts are in the platform currency.',
  })
  @ApiOkResponse({
    description: 'Totals and one row per provider',
    schema: {
      example: {
        from: '2026-11-01',
        to: '2026-11-30',
        currency: 'EGP',
        totals: {
          bookings: 3,
          cancelled: 1,
          grossRevenue: 9000,
          refunded: 1500,
          netRevenue: 7500,
        },
        providers: [
          {
            providerType: 'airline',
            providerId: '665f1c2e8a1b2c3d4e5f6a7b',
            providerName: 'EgyptAir',
            bookings: 2,
            cancelled: 1,
            grossRevenue: 6000,
            refunded: 1500,
            netRevenue: 4500,
          },
        ],
      },
    },
  })
  @ApiBadRequestResponse({ description: 'Bad date or from after to' })
  providers(@Query() query: AnalyticsQueryDto) {
    return this.analytics.providerAnalytics(query);
  }
}
