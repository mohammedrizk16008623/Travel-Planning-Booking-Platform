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
  ValidateIf,
  ValidateNested,
  IsBoolean,
} from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const POLICY_VERSION = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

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
      'Explicit acceptance of the hotel policy displayed for checkout (PAY-02)',
    example: true,
  })
  @IsOptional()
  @IsBoolean()
  acceptPolicies?: boolean;

  @ApiPropertyOptional({
    description:
      'Copy policy.updatedAt from GET /api/hotels/:id. Required when acceptPolicies is true.',
    example: '2026-11-20T11:30:00.000Z',
  })
  @ValidateIf(
    (booking: CreateHotelBookingDto) =>
      booking.acceptPolicies === true || booking.policyUpdatedAt !== undefined,
  )
  @Matches(POLICY_VERSION, {
    message: 'policyUpdatedAt must be the UTC timestamp from the hotel policy',
  })
  policyUpdatedAt?: string;
}
