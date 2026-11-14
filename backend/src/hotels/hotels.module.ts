// src/hotels/hotels.module.ts
import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { UsersModule } from '../users/users.module';
import { HotelRolesGuard, HotelsAuthGuard } from './auth/hotels-auth.guard';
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
    // Read-only access to the User model (account status and role checks).
    UsersModule,
    // Same secret as the login endpoint, so its tokens can be verified here.
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');
        if (!secret) {
          throw new Error('JWT_SECRET is not configured');
        }
        return { secret };
      },
    }),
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
    HotelsAuthGuard,
    HotelRolesGuard,
  ],
  exports: [HotelsService, MongooseModule], // Exports service & schemas for Alaa, Yassin, and Fady!
})
export class HotelsModule {}
