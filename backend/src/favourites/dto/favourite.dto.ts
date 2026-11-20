import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsInt, IsMongoId, IsOptional, Min } from 'class-validator';

import { FavouriteType } from '../schemas/favourite.schema';

export class FavouriteParamsDto {
  @ApiProperty({ enum: FavouriteType, description: 'What is saved' })
  @IsEnum(FavouriteType)
  type!: FavouriteType;

  @ApiProperty({
    example: '665f1c2e8a1b2c3d4e5f6a7b',
    description: 'Hotel id or public itinerary id',
  })
  @IsMongoId()
  id!: string;
}

export class ListFavouritesQueryDto {
  @ApiPropertyOptional({
    enum: FavouriteType,
    description: 'Only hotels or only itineraries. Default: both.',
  })
  @IsOptional()
  @IsEnum(FavouriteType)
  type?: FavouriteType;

  @ApiPropertyOptional({ example: 1, minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;
}
