import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBooleanString,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { ProviderType } from '../providers.service';
import { PROVIDER_TYPES } from './provider-params.dto';

/** GET /api/admin/providers (ACC-13, ACC-15). */
export class ListProvidersQuery {
  @ApiPropertyOptional({ enum: PROVIDER_TYPES })
  @IsOptional()
  @IsIn(PROVIDER_TYPES)
  type?: ProviderType;

  @ApiPropertyOptional({ description: 'Part of the provider name' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    enum: ['true', 'false'],
    description: 'Active or deactivated only',
  })
  @IsOptional()
  @IsBooleanString()
  active?: string;

  @ApiPropertyOptional({
    enum: ['true', 'false'],
    description: 'true: only providers with no moderator',
  })
  @IsOptional()
  @IsBooleanString()
  unassigned?: string;

  @ApiPropertyOptional({ type: Number, default: 1 })
  @IsOptional()
  @IsString()
  page?: string;

  @ApiPropertyOptional({ type: Number, default: 10 })
  @IsOptional()
  @IsString()
  limit?: string;
}
