import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, Matches } from 'class-validator';
import { LOCAL_DATE_TIME } from '../airport-local-time';

const IATA_CODE = /^[A-Z]{3}$/;

function uppercaseTrimmed({ value }: { value: unknown }) {
  return typeof value === 'string' ? value.trim().toUpperCase() : value;
}

export class CreateFlightDto {
  @ApiProperty({ example: 'MS777' })
  @Transform(uppercaseTrimmed)
  @IsString()
  @IsNotEmpty()
  flightNumber!: string;

  @ApiProperty({ example: 'CAI', description: 'Departure airport IATA code' })
  @Transform(uppercaseTrimmed)
  @Matches(IATA_CODE)
  departureAirport!: string;

  @ApiProperty({ example: 'LHR', description: 'Arrival airport IATA code' })
  @Transform(uppercaseTrimmed)
  @Matches(IATA_CODE)
  arrivalAirport!: string;

  @ApiProperty({
    example: '2027-06-15T10:00',
    description:
      'Local time at the departure airport. Include a UTC offset if this local time occurs twice.',
  })
  @Matches(LOCAL_DATE_TIME, {
    message:
      'departureLocalDateTime must be YYYY-MM-DDTHH:mm[:ss] with an optional UTC offset',
  })
  departureLocalDateTime!: string;

  @ApiProperty({
    example: '2027-06-15T13:30',
    description:
      'Local time at the arrival airport. Include a UTC offset if this local time occurs twice.',
  })
  @Matches(LOCAL_DATE_TIME, {
    message:
      'arrivalLocalDateTime must be YYYY-MM-DDTHH:mm[:ss] with an optional UTC offset',
  })
  arrivalLocalDateTime!: string;
}
