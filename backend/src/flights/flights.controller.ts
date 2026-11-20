import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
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
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import type { AuthenticatedRequest } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { ParseObjectIdPipe } from '../itineraries/common/parse-object-id.pipe';
import { UserRole } from '../users/schemas/user.schema';
import { CreateCabinDto } from './dto/create-cabin.dto';
import { CreateFlightDto } from './dto/create-flight.dto';
import { SearchFlightsQueryDto } from './dto/search-flights-query.dto';
import { UpdateCabinDto } from './dto/update-cabin.dto';
import { FlightsService } from './flights.service';

@ApiTags('Flights')
@Controller('api/flights')
export class FlightsController {
  constructor(private readonly flights: FlightsService) {}

  @Get('search')
  @ApiOperation({
    summary: 'Search one-way or round-trip flights (FLT-11, FLT-12, FLT-15)',
    description:
      'Optional price bounds include both endpoints and apply to eligible cabin fares per seat. Each leg can be sorted by price, duration, or departure time. A selected return must depart after the selected outbound arrives in UTC.',
  })
  @ApiOkResponse({ description: 'Paginated flights and selectable cabins' })
  @ApiBadRequestResponse({
    description: 'Invalid airport or search parameters',
  })
  search(@Query() query: SearchFlightsQueryDto) {
    return this.flights.search(query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get public flight details (FLT-17)',
    description:
      'Returns airport-local times, duration, cabin availability and baggage allowances, and the airline cancellation policy when configured.',
  })
  @ApiOkResponse({
    description: 'Flight details. An unset cancellation policy is null.',
  })
  @ApiBadRequestResponse({ description: 'Invalid flight ID' })
  @ApiNotFoundResponse({ description: 'Flight or airline not found' })
  getDetails(@Param('id', ParseObjectIdPipe) id: string) {
    return this.flights.getDetails(id);
  }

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

  @Post(':id/cabins')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Add a cabin class to an assigned airline flight (FLT-04)',
  })
  @ApiCreatedResponse({ description: 'The created cabin inventory' })
  @ApiBadRequestResponse({ description: 'Invalid flight ID or cabin details' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Assigned airline moderator required' })
  @ApiNotFoundResponse({ description: 'Flight not found' })
  @ApiConflictResponse({
    description: 'Cabin class already exists or the flight is not scheduled',
  })
  addCabin(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseObjectIdPipe) flightId: string,
    @Body() dto: CreateCabinDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.flights.addCabin(request.user.userId, flightId, dto);
  }

  @Patch(':id/cabins/:cabinId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Update cabin price or seat capacity (FLT-04, FLT-05)',
  })
  @ApiOkResponse({ description: 'The updated cabin inventory' })
  @ApiBadRequestResponse({ description: 'Invalid ID or cabin fields' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Assigned airline moderator required' })
  @ApiNotFoundResponse({ description: 'Flight or cabin not found' })
  @ApiConflictResponse({
    description:
      'Flight is not scheduled or requested seat count is unavailable',
  })
  updateCabin(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseObjectIdPipe) flightId: string,
    @Param('cabinId', ParseObjectIdPipe) cabinId: string,
    @Body() dto: UpdateCabinDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.flights.updateCabin(
      request.user.userId,
      flightId,
      cabinId,
      dto,
    );
  }
}
