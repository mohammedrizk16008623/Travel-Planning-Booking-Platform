import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsMongoId } from 'class-validator';
import { BookingType } from '../schemas/payment.schema';

export class CreatePaymentDto {
  @ApiProperty({
    enum: BookingType,
    description:
      "'flight_change' pays the fare difference of a dearer flight change (FLT-27)",
  })
  @IsEnum(BookingType)
  bookingType!: BookingType;

  @ApiProperty({
    description: 'Identifier of the flight booking or hotel reservation',
  })
  @IsMongoId()
  bookingId!: string;
}
