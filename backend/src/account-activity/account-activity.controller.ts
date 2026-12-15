import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiParam,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';
import { Model } from 'mongoose';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  JwtAuthGuard,
  type AuthenticatedRequest,
} from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { User, UserRole } from '../users/schemas/user.schema';
import { AccountActivityService } from './account-activity.service';
import { AccountActivityQueryDto } from './dto/account-activity-query.dto';

class AccountActivityParams {
  @ApiProperty({ description: 'Account ID' })
  @IsMongoId()
  id!: string;
}

/**
 * Account activity history: sign-ins, failed attempts, lockouts and password
 * and status changes. Not a numbered requirement; it supports ACC-05 and
 * ACC-16 by letting users and admins see what happened to an account.
 */
@ApiTags('Account activity')
@Controller('api')
@UseGuards(JwtAuthGuard, RolesGuard)
@ApiCookieAuth('access_token')
export class AccountActivityController {
  constructor(
    private readonly activity: AccountActivityService,
    @InjectModel(User.name) private readonly userModel: Model<User>,
  ) {}

  @Get('users/me/activity')
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary: 'View my account activity (extra to ACC-11; 10 per page)',
  })
  listMyActivity(
    @Req() request: AuthenticatedRequest,
    @Query() query: AccountActivityQueryDto,
  ) {
    return this.activity.list(request.user!.userId, query);
  }

  @Get('admin/accounts/:id/activity')
  @Roles(UserRole.ADMIN)
  @Header('Cache-Control', 'private, no-store')
  @ApiOperation({
    summary:
      'View activity for an account as an admin (extra to ACC-14; 10 per page)',
  })
  @ApiParam({ name: 'id', description: 'Account ID' })
  async listAccountActivity(
    @Param() { id }: AccountActivityParams,
    @Query() query: AccountActivityQueryDto,
  ) {
    if (!(await this.userModel.exists({ _id: id }).exec())) {
      throw new NotFoundException('Account not found');
    }

    return this.activity.list(id, query, true);
  }
}
