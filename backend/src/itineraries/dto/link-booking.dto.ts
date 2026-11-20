import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsMongoId } from 'class-validator';

import {
  BOOKING_TYPES,
  type BookingType,
} from '../schemas/itinerary-booking.schema';

/** ITN-27: link one of my confirmed bookings to a day of my itinerary. */
export class LinkBookingDto {
  @ApiProperty({ enum: BOOKING_TYPES, example: 'hotel' })
  @IsIn(BOOKING_TYPES)
  type!: BookingType;

  @ApiProperty({
    example: '6728f0c2a1b2c3d4e5f60718',
    description: 'Id of my confirmed hotel reservation or flight booking',
  })
  @IsMongoId()
  bookingId!: string;

  @ApiProperty({
    example: '6728f0c2a1b2c3d4e5f60719',
    description: 'The itinerary day to link it to',
  })
  @IsMongoId()
  dayId!: string;
}
