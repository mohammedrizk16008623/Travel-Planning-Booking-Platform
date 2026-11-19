import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AirportsService } from './airports.service';
import { AirportResponseDto } from './dto/airport-response.dto';

@ApiTags('Airports')
@Controller('api/airports')
export class AirportsController {
  constructor(private readonly airports: AirportsService) {}

  @Get()
  @ApiOperation({
    summary: 'List official airport reference records (FLT-02)',
    description: 'Public, read-only reference data sorted by IATA code.',
  })
  @ApiOkResponse({ type: AirportResponseDto, isArray: true })
  list() {
    return this.airports.list();
  }
}
