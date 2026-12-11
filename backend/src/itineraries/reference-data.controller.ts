import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import { ListCitiesQueryDto } from './dto/list-cities-query.dto';
import { ReferenceDataService } from './reference-data.service';

/**
 * The seeded countries and cities (GEN-12), read-only and open to guests.
 * The itinerary forms pick countries (ITN-01) and day cities (ITN-05) from
 * these lists, and the pages show names instead of stored codes and ids.
 */
@ApiTags('Reference data')
@Controller('api')
export class ReferenceDataController {
  constructor(private readonly referenceData: ReferenceDataService) {}

  @Get('countries')
  @ApiOperation({
    summary: 'List the seeded countries (ITN-01) — no login needed',
    description: 'Code, name and currency of every country, by name.',
  })
  @ApiOkResponse({ description: 'Every seeded country' })
  countries() {
    return this.referenceData.listCountries();
  }

  @Get('cities')
  @ApiOperation({
    summary: 'List the seeded cities (ITN-05) — no login needed',
    description:
      'Id (city_id), name and country code of every city, by name. Pass country to list one country.',
  })
  @ApiQuery({ name: 'country', required: false, example: 'EG' })
  @ApiOkResponse({ description: 'The seeded cities' })
  @ApiBadRequestResponse({ description: 'country is not a 2-letter code' })
  cities(@Query() query: ListCitiesQueryDto) {
    return this.referenceData.listCities(query.country);
  }
}
