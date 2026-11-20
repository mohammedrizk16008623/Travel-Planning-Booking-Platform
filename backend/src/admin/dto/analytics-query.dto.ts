import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, Matches } from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** BON-01: the period and provider type of the analytics. */
export class AnalyticsQueryDto {
  @ApiPropertyOptional({
    example: '2026-11-01',
    description: 'First day (UTC, inclusive). Default: 30 days before `to`.',
  })
  @IsOptional()
  @Matches(DAY, { message: 'from must be a date like 2026-11-01' })
  from?: string;

  @ApiPropertyOptional({
    example: '2026-11-30',
    description: 'Last day (UTC, inclusive). Default: today.',
  })
  @IsOptional()
  @Matches(DAY, { message: 'to must be a date like 2026-11-30' })
  to?: string;

  @ApiPropertyOptional({
    enum: ['airline', 'hotel'],
    description: 'Only airlines or only hotels. Default: both.',
  })
  @IsOptional()
  @IsIn(['airline', 'hotel'])
  type?: 'airline' | 'hotel';
}
