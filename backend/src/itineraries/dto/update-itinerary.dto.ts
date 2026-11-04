import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';

import { ItineraryVisibility } from '../schemas/itinerary.schema';
import { CreateItineraryDto } from './create-itinerary.dto';

/**
 * ITN-01: edit title, countries and start date.
 * ITN-20: switch visibility between public and private.
 */
export class UpdateItineraryDto extends PartialType(CreateItineraryDto) {
  @ApiPropertyOptional({ enum: ItineraryVisibility })
  @IsOptional()
  @IsEnum(ItineraryVisibility)
  visibility?: ItineraryVisibility;
}
