import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsString,
  IsNotEmpty,
  IsInt,
  Min,
  Max,
  IsArray,
  ArrayMaxSize,
  IsOptional,
  Length,
  Matches,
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
  @ApiPropertyOptional({
    type: [String],
    example: ['/uploads/hotels/photo1.jpg', '/uploads/hotels/photo2.png'],
    description: 'Up to 5 JPG/PNG image URLs (GEN-08)',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true }) // Checks that EVERY item inside the array is a string
  @ArrayMaxSize(5, { message: 'A hotel can have at most 5 photos (GEN-08)' })
  @Matches(/\.(jpg|jpeg|png)$/i, {
    each: true,
    message: 'Only JPG and PNG image formats are allowed (GEN-08)',
  })
  photos?: string[];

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
