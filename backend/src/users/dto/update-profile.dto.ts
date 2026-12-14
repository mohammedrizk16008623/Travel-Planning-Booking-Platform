import { Transform } from 'class-transformer';
import {
  IsString,
  IsNotEmpty,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export class UpdateProfileDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name?: string;

  /** An international or local number; empty clears it. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  )
  @ValidateIf((_, value: unknown) => value !== undefined && value !== null)
  @IsString()
  @Matches(/^(?=(?:\D*\d){7,15}\D*$)\+?[\d\s().-]+$/, {
    message: 'phone must be a valid phone number with 7 to 15 digits',
  })
  phone?: string | null;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Length(3, 3)
  @Matches(/^[A-Z]{3}$/, {
    message: 'preferredCurrency must be a 3-letter uppercase code',
  })
  preferredCurrency?: string;
}
