// dto -> Data Transfer Object
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsMongoId,
  IsOptional,
  Matches,
  Max,
  Min,
  ValidateNested,
  IsBoolean,
} from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class BookingRoomDto {
  @ApiProperty({ example: '674a1f0c2b8e4a0012345678' })
  @IsMongoId()
  roomId!: string;

  @ApiProperty({ example: 2, description: 'Adults staying in this room' })
  @IsInt()
  @Min(0)
  @Max(20)
  adults!: number;

  @ApiPropertyOptional({
    type: [Number],
    example: [4, 9],
    description: 'Ages (0-17) of the children staying in this room',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(17, { each: true })
  childrenAges: number[] = [];
}

/** HTL-16 + HTL-18: book (and hold) one or more rooms of one hotel. */
export class CreateHotelBookingDto {
  @ApiProperty({ example: '674a1f0c2b8e4a0012340000' })
  @IsMongoId()
  hotelId!: string;

  @ApiProperty({ example: '2026-12-01' })
  @Matches(DATE_ONLY, { message: 'checkIn must be YYYY-MM-DD' })
  checkIn!: string;

  @ApiProperty({ example: '2026-12-05' })
  @Matches(DATE_ONLY, { message: 'checkOut must be YYYY-MM-DD' })
  checkOut!: string;

  @ApiProperty({ type: [BookingRoomDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => BookingRoomDto)
  rooms!: BookingRoomDto[];


  @ApiPropertyOptional({
    description:
      'Explicit confirmation that the customer accepts the current hotel policies',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  acceptPolicies?: boolean;

}