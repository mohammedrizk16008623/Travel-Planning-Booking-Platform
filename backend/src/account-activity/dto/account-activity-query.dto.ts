import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Equals,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  Max,
  Min,
} from 'class-validator';
import { LIST_PAGE_SIZE } from '../../common/list-pagination';
import { AccountActivityAction } from '../schemas/account-activity.schema';

export class AccountActivityQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 1_000_000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  page?: number;

  @ApiPropertyOptional({ default: LIST_PAGE_SIZE, enum: [LIST_PAGE_SIZE] })
  @IsOptional()
  @Type(() => Number)
  @Equals(LIST_PAGE_SIZE)
  limit?: number;

  @ApiPropertyOptional({ enum: AccountActivityAction })
  @IsOptional()
  @IsEnum(AccountActivityAction)
  action?: AccountActivityAction;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true, strictSeparator: true })
  startDate?: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true, strictSeparator: true })
  endDate?: string;
}
