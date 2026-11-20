
import {
  Controller,
  Get,
  Param,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';

import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';
import { CurrentUserId } from '../../flight-bookings/current-user-id.decorator';
import { RefundDetailsService } from './refund-details.service';

@ApiTags('Refunds')
@ApiCookieAuth('access_token')
@Controller('api/refunds')
@UseGuards(JwtAuthGuard)
export class RefundsController {
  constructor(
    private readonly refundDetails: RefundDetailsService,
  ) {}

  @Get(':id')
  @ApiOperation({
    summary: 'Get my refund details (PAY-03)',
  })
  @ApiOkResponse({
    description: 'Refund status and details',
  })
  @ApiNotFoundResponse({
    description: 'Refund not found',
  })
  getRefund(
    @Param('id') refundId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.refundDetails.getForUser(refundId, userId);
  }
}
