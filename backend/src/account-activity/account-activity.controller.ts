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
import { ApiCookieAuth, ApiOperation, ApiParam } from '@nestjs/swagger';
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
  @IsMongoId()
  id!: string;
}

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
  @ApiOperation({ summary: 'View my account activity (ACC-07)' })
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
    summary: 'View activity for an account as an admin (ACC-07)',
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
