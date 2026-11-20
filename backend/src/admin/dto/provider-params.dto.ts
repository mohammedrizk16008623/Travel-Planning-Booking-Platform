import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsMongoId } from 'class-validator';
import type { ProviderType } from '../providers.service';

export const PROVIDER_TYPES: readonly ProviderType[] = ['hotel', 'airline'];

/** Route parameters of /api/admin/providers/:type/:id/... (ACC-15). */
export class ProviderParams {
  @ApiProperty({ enum: PROVIDER_TYPES, description: 'hotel or airline' })
  @IsIn(PROVIDER_TYPES)
  type!: ProviderType;

  @ApiProperty({ description: 'Id of the hotel or airline' })
  @IsMongoId()
  id!: string;
}
