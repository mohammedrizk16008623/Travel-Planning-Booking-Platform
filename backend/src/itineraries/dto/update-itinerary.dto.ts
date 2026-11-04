import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';

import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';
import { ItineraryVisibility } from '../schemas/itinerary.schema';
import { CreateItineraryDto } from './create-itinerary.dto';

/**
 * ITN-01: edit title, countries and start date.
 * ITN-20: switch visibility between public and private.
 *
 * Fields may be omitted, but an explicit `null` is validated and rejected
 * with 400. `skipNullProperties: false` makes PartialType behave like
 * OptionalButNotNull for the inherited fields.
 */
export class UpdateItineraryDto extends PartialType(CreateItineraryDto, {
  skipNullProperties: false,
}) {
  @ApiPropertyOptional({ enum: ItineraryVisibility })
  @OptionalButNotNull()
  @IsEnum(ItineraryVisibility)
  visibility?: ItineraryVisibility;
}
