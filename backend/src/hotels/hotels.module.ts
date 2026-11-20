// src/hotels/hotels.module.ts
import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import {
  HotelPhotoFilesController,
  HotelPhotosController,
} from './hotel-photos.controller';
import { HotelPhotosService } from './hotel-photos.service';
import { HotelsController } from './hotels.controller';
import { HotelPhotoStorageService } from './storage/hotel-photo-storage.service';
import { HotelsService } from './hotels.service';
import { RoomAvailabilityService } from './room-availability.service';
import { Hotel, HotelSchema } from './schemas/hotel.schema';
import { Room, RoomSchema } from './schemas/room.schema';
import {
  RoomAvailability,
  RoomAvailabilitySchema,
} from './schemas/room-availability.schema';

@Module({
  imports: [
    // Shared JwtAuthGuard and RolesGuard (and the AuthService they use).
    AuthModule,
    MongooseModule.forFeature([
      { name: Hotel.name, schema: HotelSchema },
      { name: Room.name, schema: RoomSchema },
      { name: RoomAvailability.name, schema: RoomAvailabilitySchema },
    ]),
  ],
  controllers: [
    HotelsController,
    HotelPhotosController,
    HotelPhotoFilesController,
  ],
  providers: [
    HotelsService,
    HotelPhotosService,
    HotelPhotoStorageService,
    // HTL-11/15/18: the one "is this room free?" check and the per-room lock,
    // shared with the hotel-bookings module's holds.
    RoomAvailabilityService,
  ],
  exports: [HotelsService, RoomAvailabilityService, MongooseModule], // Exports service & schemas for Alaa, Yassin, and Fady!
})
export class HotelsModule {}
