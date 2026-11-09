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
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { HotelsService } from './hotels.service';
import { CreateHotelDto, UpdateHotelDto } from './dto/create-hotel.dto';
import { CreateRoomDto, UpdateRoomDto } from './dto/room.dto';
import {
  CreateRoomAvailabilityDto,
  UpdateRoomAvailabilityDto,
} from './dto/room-availability.dto';
import { UpdateHotelPolicyDto } from './dto/hotel-policy.dto';
import { SearchHotelsQueryDto } from './dto/search-hotel.dto';
import { UserRole } from '../users/schemas/user.schema';
import {
  ACCESS_TOKEN_COOKIE,
  CurrentHotelUser,
  HotelRoles,
  HotelRolesGuard,
  HotelsAuthGuard,
} from './auth/hotels-auth.guard';
import type { HotelUser } from './auth/hotels-auth.guard';

@ApiTags('Hotels & Rooms')
@Controller('api/hotels')
export class HotelsController {
  constructor(private readonly hotelsService: HotelsService) {}

  @Post()
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.ADMIN)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({ summary: 'Create a hotel profile (Admin - HTL-01)' })
  createHotel(@Body() dto: CreateHotelDto) {
    return this.hotelsService.createHotel(dto);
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
  getHotelDetails(
    @Param('id') id: string,
    @Query('checkIn') checkIn?: string,
    @Query('checkOut') checkOut?: string,
  ) {
    return this.hotelsService.getHotelDetails(id, checkIn, checkOut);
  }

  @Patch(':id')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Update assigned hotel profile (Hotel Moderator - HTL-01)',
  })
  updateHotel(
    @Param('id') id: string,
    @Body() dto: UpdateHotelDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.hotelsService.updateHotel(id, dto, user.userId);
  }

  @Post(':id/rooms')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Add an individually bookable room to a hotel (HTL-03)',
  })
  addRoom(
    @Param('id') id: string,
    @Body() dto: CreateRoomDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.hotelsService.addRoom(id, dto, user.userId);
  }

  @Patch(':id/rooms/:roomId')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Edit room details, price, or active status (HTL-05, HTL-06)',
  })
  updateRoom(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @Body() dto: UpdateRoomDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.hotelsService.updateRoom(id, roomId, dto, user.userId);
  }

  @Delete(':id/rooms/:roomId')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Delete a room that has never been reserved (HTL-06)',
  })
  deleteRoom(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.hotelsService.deleteRoom(id, roomId, user.userId);
  }

  @Get(':id/rooms/available')
  @ApiOperation({
    summary: 'Get all free rooms in a hotel for given dates (HTL-15)',
  })
  @ApiQuery({ name: 'checkIn', required: true, example: '2026-12-01' })
  @ApiQuery({ name: 'checkOut', required: true, example: '2026-12-05' })
  getAvailableRooms(
    @Param('id') id: string,
    @Query('checkIn') checkIn: string,
    @Query('checkOut') checkOut: string,
  ) {
    return this.hotelsService.getAvailableRoomsForHotel(id, checkIn, checkOut);
  }

  @Post(':id/rooms/:roomId/availability')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'Define non-overlapping bookable date ranges for a room (HTL-04)',
  })
  addRoomAvailability(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @Body() dto: CreateRoomAvailabilityDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.hotelsService.addRoomAvailability(id, roomId, dto, user.userId);
  }

  @Patch(':id/rooms/:roomId/availability')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary:
      'Update bookable dates or block date ranges for a room (HTL-05, HTL-06)',
  })
  updateRoomAvailability(
    @Param('id') id: string,
    @Param('roomId') roomId: string,
    @Body() dto: UpdateRoomAvailabilityDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.hotelsService.updateRoomAvailability(
      id,
      roomId,
      dto,
      user.userId,
    );
  }

  @Get(':id/availability')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary: 'View each room status as Available, Booked, or Blocked (HTL-08)',
  })
  @ApiQuery({ name: 'startDate', required: true, example: '2026-12-01' })
  @ApiQuery({ name: 'endDate', required: true, example: '2026-12-10' })
  getHotelAvailability(
    @Param('id') id: string,
    @Query('startDate') startDate: string,
    @Query('endDate') endDate: string,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.hotelsService.getHotelAvailabilityCalendar(
      id,
      startDate,
      endDate,
      user.userId,
    );
  }

  @Put(':id/policies')
  @UseGuards(HotelsAuthGuard, HotelRolesGuard)
  @HotelRoles(UserRole.HOTEL_MODERATOR)
  @ApiCookieAuth(ACCESS_TOKEN_COOKIE)
  @ApiOperation({
    summary:
      'Set hotel check-in/out times and cancellation tiers (HTL-09, HTL-10)',
  })
  updatePolicies(
    @Param('id') id: string,
    @Body() dto: UpdateHotelPolicyDto,
    @CurrentHotelUser() user: HotelUser,
  ) {
    return this.hotelsService.updatePolicies(id, dto, user.userId);
  }
}
