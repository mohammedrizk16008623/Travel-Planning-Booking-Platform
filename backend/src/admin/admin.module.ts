import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { Hotel, HotelSchema } from '../hotels/schemas/hotel.schema';
import { ModeratorsController } from './moderators.controller';
import { ModeratorsService } from './moderators.service';

@Module({
  imports: [
    UsersModule,
    AuthModule,
    MongooseModule.forFeature([{ name: Hotel.name, schema: HotelSchema }]),
  ],
  controllers: [AdminController, ModeratorsController],
  providers: [AdminService, ModeratorsService],
})
export class AdminModule {}
