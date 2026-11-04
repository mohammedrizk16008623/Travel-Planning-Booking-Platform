import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsEnum, ValidateIf } from 'class-validator';

import { ItineraryVisibility } from '../schemas/itinerary.schema';
import { CreateItineraryDto } from './create-itinerary.dto';

/**
 * ITN-01: edit title, countries and start date.
 * ITN-20: switch visibility between public and private.
 *
 * Fields may be omitted, but an explicit `null` is validated (and rejected
 * with 400). Plain `@IsOptional()` would skip validation for `null` too and
 * let it reach the database.
 */
export class UpdateItineraryDto extends PartialType(CreateItineraryDto, {
  skipNullProperties: false,
}) {
  @ApiPropertyOptional({ enum: ItineraryVisibility })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsEnum(ItineraryVisibility)
  visibility?: ItineraryVisibility;
}
