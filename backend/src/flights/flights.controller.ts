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
  ApiServiceUnavailableResponse,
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
import { ListMyFlightsQueryDto } from './dto/list-my-flights-query.dto';
import { SearchFlightsQueryDto } from './dto/search-flights-query.dto';
import { UpdateCabinDto } from './dto/update-cabin.dto';
import { UpdateFlightScheduleDto } from './dto/update-flight-schedule.dto';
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

  // Before ':id', so "mine" is not read as a flight ID
  @Get('mine')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      "The assigned airline's flights, with seats left per cabin (Airline moderator, FLT-06, FLT-29, GEN-05)",
  })
  @ApiOkResponse({ description: 'Paginated flights of the airline' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({
    description: 'Exactly one assigned airline is required',
  })
  listMine(
    @Query() query: ListMyFlightsQueryDto,
    @Req() request: AuthenticatedRequest,
  ) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.flights.listMine(request.user.userId, query);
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

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.AIRLINE_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Edit the schedule of an assigned airline flight (FLT-05)',
    description:
      'Dates and times entered in this request are local to the selected airport. An airport-only change preserves the existing UTC instant. Airports cannot change once the flight has any booking.',
  })
  @ApiOkResponse({ description: 'The updated flight schedule' })
  @ApiBadRequestResponse({ description: 'Invalid flight ID or schedule' })
  @ApiUnauthorizedResponse({ description: 'Authentication required' })
  @ApiForbiddenResponse({ description: 'Assigned airline moderator required' })
  @ApiNotFoundResponse({ description: 'Flight not found' })
  @ApiConflictResponse({
    description:
      'Flight, booking state, or duplicate local departure date prevents the edit',
  })
  @ApiServiceUnavailableResponse({
    description: 'Confirmed-booking notification integration is unavailable',
  })
  updateSchedule(
    @Req() request: AuthenticatedRequest,
    @Param('id', ParseObjectIdPipe) flightId: string,
    @Body() dto: UpdateFlightScheduleDto,
  ) {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }
    return this.flights.updateSchedule(request.user.userId, flightId, dto);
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
