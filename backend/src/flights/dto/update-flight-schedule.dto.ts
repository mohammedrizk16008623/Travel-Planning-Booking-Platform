import { PartialType, PickType } from '@nestjs/swagger';
import { CreateFlightDto } from './create-flight.dto';

export class UpdateFlightScheduleDto extends PartialType(
  PickType(CreateFlightDto, [
    'departureAirport',
    'arrivalAirport',
    'departureLocalDateTime',
    'arrivalLocalDateTime',
  ] as const),
  { skipNullProperties: false },
) {}
