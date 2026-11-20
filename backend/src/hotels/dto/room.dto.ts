import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsString,
  IsNotEmpty,
  IsEnum,
  IsInt,
  Min,
  IsNumber,
  IsPositive,
  IsOptional,
  IsBoolean,
} from 'class-validator';
import { RoomType } from '../schemas/room.schema';

export class CreateRoomDto {
  @ApiProperty({
    example: '101',
    description: 'Unique room number/name within this hotel (HTL-03)',
  })
  @IsString()
  @IsNotEmpty()
  roomNumber: string;

  @ApiProperty({ enum: RoomType, example: RoomType.DOUBLE })
  @IsEnum(RoomType)
  type: RoomType;

  @ApiProperty({
    example: 2,
    minimum: 1,
    description: 'Number of beds in the room',
  })
  @IsInt()
  @Min(1)
  beds: number;

  @ApiProperty({
    example: 2,
    minimum: 1,
    description: 'Maximum guests allowed in this room (>= 1)',
  })
  @IsInt()
  @Min(1)
  maxOccupancy: number;

  @ApiProperty({ example: 150, description: 'Price per night in EGP (> 0)' })
  @IsNumber()
  @IsPositive({
    message: 'pricePerNight must be strictly greater than 0 (HTL-03)',
  })
  pricePerNight: number;
}

export class UpdateRoomDto {
  @ApiPropertyOptional({ example: 2, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  beds?: number;

  @ApiPropertyOptional({ example: 3, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  maxOccupancy?: number;

  @ApiPropertyOptional({ example: 180, description: 'Price per night in EGP' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  pricePerNight?: number;

  @ApiPropertyOptional({
    example: true,
    description:
      'Set to false to deactivate room (HTL-06). Rejected if overlapping reservations exist.',
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
