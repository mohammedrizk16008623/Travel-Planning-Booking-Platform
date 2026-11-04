import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsMongoId,
  IsNotEmpty,
  IsString,
  MaxLength,
} from 'class-validator';

import { IsCurrencyCode, IsMoneyAmount } from '../common/money.decorators';
import { OptionalButNotNull } from '../common/optional-but-not-null.decorator';
import { BudgetCategory } from '../schemas/budget-entry.schema';
import { TransportMode } from '../schemas/transport-cost.schema';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const trimLower = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toLowerCase() : value;

/** ITN-14: add a budget entry to a day. */
export class CreateBudgetEntryDto {
  @ApiProperty({ enum: BudgetCategory, example: BudgetCategory.FOOD })
  @IsEnum(BudgetCategory)
  category!: BudgetCategory;

  @ApiProperty({ example: 350, minimum: 0 })
  @IsMoneyAmount()
  amount!: number;

  @ApiProperty({ example: 'EGP', description: 'A supported currency code' })
  @IsCurrencyCode()
  currency!: string;

  @ApiPropertyOptional({ example: 'Dinner by the Nile', maxLength: 200 })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  note?: string;
}

/** ITN-14: edit a budget entry (omitted fields are unchanged). */
export class UpdateBudgetEntryDto extends PartialType(CreateBudgetEntryDto, {
  skipNullProperties: false,
}) {}

/** ITN-16: add an intercity transport cost. */
export class CreateTransportCostDto {
  @ApiProperty({ enum: TransportMode, example: TransportMode.FLIGHT })
  @IsEnum(TransportMode)
  mode!: TransportMode;

  @ApiProperty({ example: 'cairo', description: 'city_id (seeded list)' })
  @Transform(trimLower)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fromCityId!: string;

  @ApiProperty({ example: 'paris', description: 'city_id (seeded list)' })
  @Transform(trimLower)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  toCityId!: string;

  @ApiProperty({ example: 4200, minimum: 0 })
  @IsMoneyAmount()
  amount!: number;

  @ApiProperty({ example: 'EUR', description: 'A supported currency code' })
  @IsCurrencyCode()
  currency!: string;

  @ApiProperty({
    example: '6728f0c2a1b2c3d4e5f60718',
    description: 'The day of travel (a day of this itinerary)',
  })
  @IsMongoId()
  dayId!: string;

  @ApiPropertyOptional({ example: 'EgyptAir MS799', maxLength: 200 })
  @OptionalButNotNull()
  @Transform(trim)
  @IsString()
  @MaxLength(200)
  note?: string;
}

/** ITN-16: edit a transport cost (omitted fields are unchanged). */
export class UpdateTransportCostDto extends PartialType(
  CreateTransportCostDto,
  { skipNullProperties: false },
) {}
