import { IsMongoId } from 'class-validator';

/** Route parameter of /api/admin/{hotels|airlines}/:id/... (ACC-15). */
export class ProviderIdParam {
  @IsMongoId()
  id!: string;
}
