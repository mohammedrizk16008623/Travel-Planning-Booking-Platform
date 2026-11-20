import {
  IsEmail,
  IsNotEmpty,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';

/**
 * ACC-07a / ACC-13: the first login with a temporary password set by an
 * admin. The new password follows the ACC-01 password rules.
 */
export class ChangeTemporaryPasswordDto {
  @IsEmail()
  email!: string;

  @IsString()
  @IsNotEmpty()
  temporaryPassword!: string;

  @IsString()
  @MinLength(8)
  @Matches(/^(?=.*[A-Za-z])(?=.*\d).+$/, {
    message: 'Password must contain at least one letter and one number',
  })
  newPassword!: string;
}
