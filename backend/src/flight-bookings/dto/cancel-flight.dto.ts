import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** FLT-06 body (optional): why the airline cancelled the flight. */
export class CancelFlightDto {
  @ApiPropertyOptional({
    example: 'Aircraft maintenance',
    maxLength: 500,
    description: 'Shown to every affected passenger in their notification.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(500)
  reason?: string;
}
