import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsMongoId } from 'class-validator';
import { BookingType } from '../schemas/payment.schema';

export class CreatePaymentDto {
  @ApiProperty({ enum: BookingType })
  @IsEnum(BookingType)
  bookingType!: BookingType;

  @ApiProperty({
    description: 'Identifier of the flight booking or hotel reservation',
  })
  @IsMongoId()
  bookingId!: string;
}
