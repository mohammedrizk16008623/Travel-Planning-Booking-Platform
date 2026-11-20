import { Transform } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';

export class UpdateProfileDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ValidateIf((_, value: unknown) => value !== undefined && value !== null)
  @IsString()
  phone?: string | null;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Length(3, 3)
  @Matches(/^[A-Z]{3}$/, {
    message: 'preferredCurrency must be a 3-letter uppercase code',
  })
  preferredCurrency?: string;
}
