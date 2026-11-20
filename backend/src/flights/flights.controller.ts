import {
  Body,
  Controller,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { UserRole } from '../users/schemas/user.schema';
import { CreateFlightDto } from './dto/create-flight.dto';
import { FlightsService } from './flights.service';

@ApiTags('Flights')
@Controller('api/flights')
export class FlightsController {
  constructor(private readonly flights: FlightsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Create a scheduled flight for the assigned airline (FLT-03)',
  })
  @ApiCreatedResponse({ description: 'The created flight with UTC timestamps' })
  @ApiBadRequestResponse({
    description: 'Invalid airports, local times, or flight fields',
  })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Assigned airline moderator required' })
  @ApiConflictResponse({
    description: 'Flight number already used on the local departure date',
  })
  create(@Req() request: AuthenticatedRequest, @Body() dto: CreateFlightDto) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.flights.create(request.user.userId, dto);
  }
}
