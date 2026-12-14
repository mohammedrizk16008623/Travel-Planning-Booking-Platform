// src/hotels/hotels.controller.ts
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import {
  HotelsService,
  type HotelDetails,
  type ModeratorHotel,
} from './hotels.service';
import { CreateHotelDto, UpdateHotelDto } from './dto/create-hotel.dto';
import { CreateRoomDto, UpdateRoomDto } from './dto/room.dto';
import {
  CreateRoomAvailabilityDto,
  UpdateRoomAvailabilityDto,
} from './dto/room-availability.dto';
import { UpdateHotelPolicyDto } from './dto/hotel-policy.dto';
import { SearchHotelsQueryDto } from './dto/search-hotel.dto';
import { Roles } from '../auth/decorators/roles.decorator';
import { paginateList, parseListPage } from '../common/list-pagination';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { CurrentUserId } from './current-user-id.decorator';
import { UserRole } from '../users/schemas/user.schema';

@ApiTags('Hotels & Rooms')
@Controller('api/hotels')
export class HotelsController {
  constructor(private readonly hotelsService: HotelsService) {}

  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Create a hotel profile (Admin - HTL-01)' })
  createHotel(@Body() dto: CreateHotelDto) {
    return this.hotelsService.createHotel(dto);
  }

  // IMPORTANT: /mine must be declared BEFORE /:id
  @Get('mine')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'Get the assigned hotel with all rooms and upcoming ranges (Hotel Moderator dashboard)',
  })
  getMyHotel(@CurrentUserId() userId: string): Promise<ModeratorHotel> {
    return this.hotelsService.getModeratorHotel(userId);
  }

  // IMPORTANT: /search must be declared BEFORE /:id
  @Get('search')
  @ApiOperation({
    summary: 'Search, filter, and sort available hotels (HTL-11, HTL-12)',
  })
  searchHotels(@Query() query: SearchHotelsQueryDto) {
    return this.hotelsService.searchHotels(query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get hotel details and optional available rooms (HTL-02)',
  })
  @ApiQuery({ name: 'checkIn', required: false, example: '2026-12-01' })
  @ApiQuery({ name: 'checkOut', required: false, example: '2026-12-05' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  getHotelDetails(
    @Param('id') id: string,
    @Query('checkIn') checkIn?: string,
    @Query('checkOut') checkOut?: string,
    @Query('page') page?: string,
  ): Promise<HotelDetails> {
    return this.hotelsService.getHotelDetails(
      id,
      checkIn,
      checkOut,
      parseListPage(page),
    );
  }

  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Update assigned hotel profile (Hotel Moderator - HTL-01)',
  })
  updateHotel(
    @Param('id') id: string,
    @Body() dto: UpdateHotelDto,
    @CurrentUserId() userId: string,
  ) {
    return this.hotelsService.updateHotel(id, dto, userId);
  }

  @Post(':id/rooms')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Add an individually bookable room to a hotel (HTL-03)',
  })
  addRoom(
    @Param('id') id: string,
    @Body() dto: CreateRoomDto,
    @CurrentUserId() userId: string,
  ) {
    return this.hotelsService.addRoom(id, dto, userId);
  }

  @Patch(':id/rooms/:roomId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Edit room details, price, or active status (HTL-05, HTL-06)',
  })
  updateRoom(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @Body() dto: UpdateRoomDto,
    @CurrentUserId() userId: string,
  ) {
    return this.hotelsService.updateRoom(id, roomId, dto, userId);
  }

  @Delete(':id/rooms/:roomId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Delete a room that has never been reserved (HTL-06)',
  })
  deleteRoom(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.hotelsService.deleteRoom(id, roomId, userId);
  }

  @Get(':id/rooms/available')
  @ApiOperation({
    summary: 'List free rooms for given dates, 10 per page (HTL-15, GEN-05)',
  })
  @ApiQuery({ name: 'checkIn', required: true, example: '2026-12-01' })
  @ApiQuery({ name: 'checkOut', required: true, example: '2026-12-05' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  async getAvailableRooms(
    @Param('id') id: string,
    @Query('checkIn') checkIn: string,
    @Query('checkOut') checkOut: string,
    @Query('page') page: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const currentPage = parseListPage(page);
    const rooms = await this.hotelsService.getAvailableRoomsForHotel(
      id,
      checkIn,
      checkOut,
    );
    return this.paginatedRooms(rooms, currentPage, response);
  }

  @Post(':id/rooms/:roomId/availability')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'Define non-overlapping bookable date ranges for a room (HTL-04)',
  })
  addRoomAvailability(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @Body() dto: CreateRoomAvailabilityDto,
    @CurrentUserId() userId: string,
  ) {
    return this.hotelsService.addRoomAvailability(id, roomId, dto, userId);
  }

  @Patch(':id/rooms/:roomId/availability')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'Update bookable dates or block date ranges for a room (HTL-05, HTL-06)',
  })
  updateRoomAvailability(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @Body() dto: UpdateRoomAvailabilityDto,
    @CurrentUserId() userId: string,
  ) {
    return this.hotelsService.updateRoomAvailability(id, roomId, dto, userId);
  }

  @Delete(':id/rooms/:roomId/availability/:rangeId')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({ summary: 'Unblock a blocked date range of a room (HTL-06)' })
  unblockRoomDates(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @Param('rangeId') rangeId: string,
    @CurrentUserId() userId: string,
  ) {
    return this.hotelsService.unblockRoomDates(id, roomId, rangeId, userId);
  }

  @Get(':id/availability')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary: 'View each room status as Available, Booked, or Blocked (HTL-08)',
  })
  @ApiQuery({ name: 'startDate', required: true, example: '2026-12-01' })
  @ApiQuery({ name: 'endDate', required: true, example: '2026-12-10' })
  @ApiQuery({ name: 'page', required: false, example: 1 })
  async getHotelAvailability(
    @Param('id') id: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @CurrentUserId() userId: string,
    @Query('page') page: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const currentPage = parseListPage(page);
    const rooms = await this.hotelsService.getHotelAvailabilityCalendar(
      id,
      startDate,
      endDate,
      userId,
    );
    return this.paginatedRooms(rooms, currentPage, response);
  }

  private paginatedRooms<T>(rows: T[], page: number, response: Response) {
    const { items, meta } = paginateList(rows, page);
    response.set({
      'X-Page': String(meta.page),
      'X-Page-Size': String(meta.pageSize),
      'X-Total-Count': String(meta.totalItems),
      'X-Total-Pages': String(meta.totalPages),
    });
    return items;
  }

  @Put(':id/policies')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth('access_token')
  @ApiOperation({
    summary:
      'Set hotel check-in/out times and cancellation tiers (HTL-09, HTL-10)',
  })
  updatePolicies(
    @Param('id') id: string,
    @Body() dto: UpdateHotelPolicyDto,
    @CurrentUserId() userId: string,
  ) {
    return this.hotelsService.updatePolicies(id, dto, userId);
  }
}
