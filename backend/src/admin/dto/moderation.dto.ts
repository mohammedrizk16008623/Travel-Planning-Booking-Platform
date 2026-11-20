import { IsEnum, IsIn, IsMongoId } from 'class-validator';
import { ContentType } from '../schemas/content-report.schema';

export type Resolution = 'dismiss' | 'hide' | 'delete';

/** GEN-10: how an admin resolves an open report. */
export class ResolveReportDto {
  @IsIn(['dismiss', 'hide', 'delete'])
  resolution!: Resolution;
}

/** GEN-10: /api/admin/content/:type/:id */
export class ContentParams {
  @IsEnum(ContentType)
  type!: ContentType;

  @IsMongoId()
  id!: string;
}

export class ReportIdParam {
  @IsMongoId()
  id!: string;
}
