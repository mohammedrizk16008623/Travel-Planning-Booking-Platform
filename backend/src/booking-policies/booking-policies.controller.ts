import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUserId } from '../hotels/current-user-id.decorator';
import { UserRole } from '../users/schemas/user.schema';
import { BookingPoliciesService } from './booking-policies.service';
import {
  AcceptPoliciesDto,
  BookingPoliciesParams,
  BookingPoliciesView,
  POLICY_BOOKING_TYPES,
} from './dto/booking-policies.dto';

/** PAY-02: provider policies are shown and accepted before payment. */
@ApiTags('Payments')
@ApiCookieAuth('access_token')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.USER)
@Controller('api/bookings')
export class BookingPoliciesController {
  constructor(private readonly policies: BookingPoliciesService) {}

  @Get(':type/:id/policies')
  @ApiOperation({
    summary: 'Show the provider policies of my booking (PAY-02)',
    description:
      'Hotel bookings: check-in/check-out times and cancellation tiers of the hotel. Flight bookings: baggage rules and cancellation tiers of each flight. Also says whether they were accepted.',
  })
  @ApiParam({ name: 'type', enum: POLICY_BOOKING_TYPES })
  @ApiOkResponse({ type: BookingPoliciesView })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  getPolicies(
    @Param() { type, id }: BookingPoliciesParams,
    @CurrentUserId() userId: string,
  ) {
    return this.policies.getPolicies(userId, type, id);
  }

  @Post(':type/:id/accept-policies')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Accept the provider policies of my booking (PAY-02)',
    description:
      'Records the acceptance with a timestamp. Required before paying (POST /api/payments). Only while the booking is Pending Payment, its hold is active and payment has not started.',
  })
  @ApiParam({ name: 'type', enum: POLICY_BOOKING_TYPES })
  @ApiOkResponse({ type: BookingPoliciesView })
  @ApiNotFoundResponse({ description: 'No such booking of mine' })
  @ApiConflictResponse({
    description:
      'Not awaiting payment, hold expired, payment started, or the hotel changed its policies',
  })
  acceptPolicies(
    @Param() { type, id }: BookingPoliciesParams,
    @Body() dto: AcceptPoliciesDto,
    @CurrentUserId() userId: string,
  ) {
    return this.policies.acceptPolicies(userId, type, id, dto.policyVersion);
  }
}
