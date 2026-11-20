import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';
import { ContentType } from '../schemas/content-report.schema';

/** GEN-09: report a post, comment, review or itinerary with a reason. */
export class CreateReportDto {
  @IsEnum(ContentType)
  contentType!: ContentType;

  @IsMongoId()
  contentId!: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  reason!: string;
}
