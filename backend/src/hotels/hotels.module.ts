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
  providers: [HotelsService, HotelPhotosService, HotelPhotoStorageService],
  exports: [HotelsService, MongooseModule], // Exports service & schemas for Alaa, Yassin, and Fady!
})
export class HotelsModule {}
