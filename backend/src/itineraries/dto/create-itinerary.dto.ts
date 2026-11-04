import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsNotEmpty,
  IsString,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const toUpperCodes = ({ value }: { value: unknown }) =>
  Array.isArray(value)
    ? (value as unknown[]).map((code) =>
        typeof code === 'string' ? code.trim().toUpperCase() : code,
      )
    : value;

/** ITN-01: create an itinerary (private by default). */
export class CreateItineraryDto {
  @ApiProperty({ example: 'Two weeks in Egypt and France', maxLength: 100 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  title!: string;

  @ApiProperty({
    example: ['EG', 'FR'],
    description: 'ISO country codes from the seeded countries list',
    type: [String],
  })
  @Transform(toUpperCodes)
  @IsArray()
  @ArrayMinSize(1, { message: 'Select at least one country' })
  @ArrayMaxSize(50)
  @ArrayUnique({ message: 'Countries must not repeat' })
  @IsString({ each: true })
  @Length(2, 2, { each: true, message: 'Each country must be a 2-letter code' })
  countries!: string[];

  @ApiProperty({ example: '2026-12-01', description: 'Format YYYY-MM-DD' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'startDate must be YYYY-MM-DD' })
  @IsDateString({ strict: true })
  startDate!: string;
}
