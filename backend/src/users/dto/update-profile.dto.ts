import {
  IsOptional,
  IsString,
  IsNotEmpty,
  Length,
  Matches,
  ValidateIf,
} from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ValidateIf((_, value: unknown) => value !== undefined && value !== null)
  @IsString()
  phone?: string | null;

  @IsOptional()
  @IsString()
  @Length(3, 3)
  @Matches(/^[A-Z]{3}$/, {
    message: 'preferredCurrency must be a 3-letter uppercase code',
  })
  preferredCurrency?: string;
}
