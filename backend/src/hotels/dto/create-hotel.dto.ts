import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsString,
  IsNotEmpty,
  IsInt,
  Min,
  Max,
  IsArray,
  IsOptional,
  Length,
} from 'class-validator';

export class CreateHotelDto {
  @ApiProperty({ example: 'Nile Ritz-Carlton', description: 'Hotel name' })
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({
    example: '1113 Corniche El Nil',
    description: 'Street address',
  })
  @IsString()
  @IsNotEmpty()
  address: string;

  @ApiProperty({
    example: 'cairo',
    description: 'Must match a seeded city_id from Cities.csv (GEN-12)',
  })
  @IsString()
  @IsNotEmpty()
  cityId: string;

  @ApiProperty({
    example: 'EG',
    description: '2-letter ISO country code from Countries.csv (GEN-12)',
  })
  @IsString()
  @Length(2, 2)
  countryCode: string;

  @ApiProperty({ example: 'Luxury 5-star hotel overlooking the Nile river.' })
  @IsString()
  @IsNotEmpty()
  description: string;

  // GEN-08: Up to 5 images per hotel (JPG/PNG, <= 5MB)
  // GEN-08: photos are added and removed only through the upload routes
  // (POST/DELETE /api/hotels/:id/photos), which check type, size and count.

  @ApiProperty({
    example: 5,
    minimum: 1,
    maximum: 5,
    description: 'Star rating (1-5)',
  })
  @IsInt()
  @Min(1)
  @Max(5)
  starClass: number;

  @ApiPropertyOptional({
    type: [String],
    example: ['WiFi', 'Pool', 'Spa', 'Airport Shuttle'],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  amenities?: string[];
}

// PartialType automatically copies all fields from CreateHotelDto
// and makes every field optional for PATCH /api/hotels/:id (HTL-01)!
export class UpdateHotelDto extends PartialType(CreateHotelDto) {}
