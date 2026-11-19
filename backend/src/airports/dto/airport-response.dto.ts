import { ApiProperty } from '@nestjs/swagger';

export class AirportResponseDto {
  @ApiProperty({ example: 'CAI', description: 'IATA airport code' })
  iata!: string;

  @ApiProperty({ example: 'Cairo International Airport' })
  name!: string;

  @ApiProperty({ example: 'cairo', description: 'Official city identifier' })
  cityId!: string;

  @ApiProperty({ example: 'EG', description: 'Official country code' })
  countryCode!: string;

  @ApiProperty({ example: 'Africa/Cairo', description: 'IANA time zone' })
  timeZone!: string;
}
